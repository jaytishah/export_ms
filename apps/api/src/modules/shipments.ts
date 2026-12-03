import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  MILESTONES, SHIPMENT_STATES, ShipmentBookingSchema, ShipmentMilestoneSchema, portCharges, shipmentState,
  type MilestoneKey, type ShipmentBooking, type ShipmentListRow, type ShipmentView,
} from '@jahaaz/shared';
import { upsertExpiryClock } from '../core/clocks';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { shipment, shipmentMilestone } from '../db/schema';
import { syncRealisationClocks } from './finance';
import { syncMerchantClocksForShipment } from './merchant-export';

const CUTOFFS = [
  { key: 'docCutoff', label: 'documents cut-off' },
  { key: 'vgmCutoff', label: 'VGM cut-off' },
  { key: 'gateCutoff', label: 'gate-in cut-off' },
] as const;

/** Joins a shipment to its order and buyer; sales staff limited to their own buyers see only those shipments. */
const base = () => {
  const c = ctx();
  return sql`
    from lgx.shipment s
    join ord.sales_order so on so.id = s.sales_order_id
    join ord.proforma_invoice p on p.id = so.proforma_id
    join sales.quotation q on q.id = p.quotation_id
    join sales.opportunity o on o.id = q.opportunity_id
    join mdm.buyer b on b.id = o.buyer_id
    where true ${c.scope === 'own' ? sql`and b.owner_id = ${c.userId}` : sql``}`;
};

const columns = sql`s.id, s.number, so.number as sales_order_number, b.legal_name as buyer_name, s.state, s.booking, s.version, o.id as enquiry_id`;
type Raw = { id: string; number: string; sales_order_number: string; buyer_name: string; state: ShipmentListRow['state']; booking: ShipmentBooking | null; version: number; enquiry_id: string };

const listRow = (r: Raw): ShipmentListRow => ({
  id: r.id, number: r.number, salesOrderNumber: r.sales_order_number, buyerName: r.buyer_name, state: r.state,
  mode: r.booking?.mode ?? null, portOfDischarge: r.booking?.portOfDischarge ?? null, etd: r.booking?.etd ?? null, eta: r.booking?.eta ?? null,
  containers: r.booking?.containers.length ?? 0,
});

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10); // IST date

@Controller('v1/shipments') @Can('shipments.read')
export class ShipmentsController {
  @Get()
  async list(@Query() query: unknown): Promise<ShipmentListRow[]> {
    const { q, state } = z.object({ q: z.string().trim().max(160).optional(), state: z.enum(SHIPMENT_STATES).optional() }).parse(query);
    const pattern = q ? `%${q.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await db().execute<Raw>(sql`select ${columns} ${base()}
      ${state ? sql`and s.state = ${state}` : sql``}
      ${pattern ? sql`and (s.number ilike ${pattern} or so.number ilike ${pattern} or b.legal_name ilike ${pattern}
        or s.booking->>'bookingNo' ilike ${pattern} or s.booking->>'blNumber' ilike ${pattern})` : sql``}
      order by s.created_at desc limit 200`);
    return rows.rows.map(listRow);
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string): Promise<ShipmentView> {
    const [r] = (await db().execute<Raw>(sql`select ${columns} ${base()} and s.id = ${id}`)).rows;
    if (!r) throw notFound('Shipment');
    const ms = await db().execute<{ id: string; kind: MilestoneKey; occurred_on: string; note: string | null; created_by: string | null }>(sql`
      select m.id, m.kind, m.occurred_on::text, m.note, (select u.name from core."user" u where u.id = m.created_by) as created_by
      from lgx.shipment_milestone m where m.shipment_id = ${id}`);
    const order = MILESTONES.map((m) => m.key as MilestoneKey);
    const milestones = ms.rows.sort((a, b) => a.occurred_on.localeCompare(b.occurred_on) || order.indexOf(a.kind) - order.indexOf(b.kind))
      .map((m) => ({ id: m.id, kind: m.kind, occurredOn: m.occurred_on, note: m.note, createdBy: m.created_by }));
    const on = (k: MilestoneKey) => milestones.find((m) => m.kind === k)?.occurredOn;
    const b = r.booking;
    const charges = b ? portCharges({ discharged: on('discharged'), gateOut: on('gate_out'), emptyReturned: on('empty_returned') }, today(),
      { demurrage: b.freeDaysDemurrage, detention: b.freeDaysDetention }, { demurrage: b.demurrageRateInr, detention: b.detentionRateInr },
      b.containers.length) : null;
    return { ...listRow(r), version: r.version, enquiryId: r.enquiry_id, booking: b, milestones, charges };
  }

  /** Books the shipment or updates its routing and containers; cut-offs become deadline clocks on Home. */
  @Put(':id/booking') @Can('shipments.read', 'shipments.write')
  async book(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { version, ...booking } = ShipmentBookingSchema.parse(body);
    const current = await this.get(id);
    if (current.version !== version) throw conflict('This shipment changed. Reload it before saving.');
    const c = ctx();
    const state = shipmentState(current.milestones.map((m) => m.kind), true);
    await db().update(shipment).set({ booking, state, version: version + 1, updated_by: c.userId, updated_at: new Date() }).where(eq(shipment.id, id));
    await this.syncCutoffs(id, current.number, booking, current.milestones.map((m) => m.kind));
    await emit({ type: 'lgx.shipment.booked', aggregateType: 'lgx.shipment', aggregateId: id, payload: { state } });
    return { version: version + 1, state };
  }

  /** Records (or re-dates) a milestone; the shipment's state follows the furthest milestone reached. */
  @Post(':id/milestones') @Can('shipments.read', 'shipments.write')
  async milestone(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = ShipmentMilestoneSchema.parse(body);
    const current = await this.get(id);
    if (input.occurredOn > today()) throw badRequest('A milestone cannot be in the future', { occurredOn: 'Future date' });
    const c = ctx();
    const existing = current.milestones.find((m) => m.kind === input.kind);
    if (existing) {
      await db().update(shipmentMilestone).set({ occurred_on: input.occurredOn, note: input.note || null, updated_by: c.userId, updated_at: new Date(), version: sql`${shipmentMilestone.version} + 1` })
        .where(and(eq(shipmentMilestone.id, existing.id), eq(shipmentMilestone.shipment_id, id)));
    } else {
      await db().insert(shipmentMilestone).values({
        id: uuidv7(), tenant_id: c.tenantId!, shipment_id: id, kind: input.kind, occurred_on: input.occurredOn, note: input.note || null,
        created_by: c.userId, updated_by: c.userId,
      });
    }
    const kinds = [...new Set([...current.milestones.map((m) => m.kind), input.kind])];
    const state = shipmentState(kinds, !!current.booking);
    await db().update(shipment).set({ state, version: current.version + 1, updated_by: c.userId, updated_at: new Date() }).where(eq(shipment.id, id));
    if (current.booking) await this.syncCutoffs(id, current.number, current.booking, kinds);
    if (input.kind === 'leo' || input.kind === 'departed') {
      await syncRealisationClocks([id]);
      await upsertExpiryClock({ subjectType: 'lgx.shipment.lut_export', subjectId: id, title: '', dueDate: null }); // exported: Rule 96A met
      await syncMerchantClocksForShipment(id);
    }
    await emit({ type: 'lgx.shipment.milestone', aggregateType: 'lgx.shipment', aggregateId: id, payload: { kind: input.kind, state } });
    return { state, version: current.version + 1 };
  }

  /**
   * One deadline clock per cut-off. Cut-offs stop mattering once the cargo has gated in (documents and
   * gate-in) or the vessel has sailed (all of them), so those milestones close the clocks.
   */
  private async syncCutoffs(id: string, number: string, booking: ShipmentBooking, kinds: MilestoneKey[]) {
    const sailed = kinds.includes('departed');
    for (const { key, label } of CUTOFFS) {
      const done = sailed || (key !== 'vgmCutoff' && kinds.includes('gate_in'));
      // ponytail: clocks are day-resolution (end of the cut-off day); hour-level cut-offs need a timed clock kind.
      await upsertExpiryClock({
        subjectType: `lgx.shipment.${key}`, subjectId: id, title: `${number}: ${label}`, dueDate: done ? null : (booking[key]?.slice(0, 10) ?? null),
        warnDays: [3, 1], nextAction: `Meet the ${label}`,
      });
    }
  }
}
