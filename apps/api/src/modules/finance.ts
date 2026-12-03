import { Body, Controller, Get, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Dec, RemittanceSchema, addMonths, realisation, realisationMonths, type RealisationRow, type RemittanceRow } from '@jahaaz/shared';
import { resolveRule, upsertExpiryClock } from '../core/clocks';
import { ctx, db } from '../core/context';
import { badRequest } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { remittance } from '../db/schema';

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** FEMA realisation period for a shipment: the `fema_realisation` rule in force on its shipment date (9 months if none is seeded). */
async function periodMonths(shippedOn: string | null, currency: string | null, cache = new Map<string, number>()) {
  const on = shippedOn ?? today();
  const key = `${on}:${currency === 'INR'}`;
  if (!cache.has(key)) {
    const r = await resolveRule<{ months: number; inr_months?: number }>('fema_realisation', 'goods', on);
    cache.set(key, r ? realisationMonths(r.value, currency) : 9);
  }
  return cache.get(key)!;
}

type RegisterRaw = {
  id: string; number: string; so_number: string; buyer: string; owner_id: string | null; currency: string | null; total: string | null;
  shipped_on: string | null; realised: string;
};

/** Every shipment with its invoice value (the accepted quote), shipment date (departure, else LEO) and what remittances paid. */
async function registerRows(opts: { shipmentIds?: string[]; ownOnly?: boolean } = {}) {
  const c = ctx();
  const ids = opts.shipmentIds;
  const rows = await db().execute<RegisterRaw>(sql`
    select s.id, s.number, so.number as so_number, b.legal_name as buyer, b.owner_id,
           r.snapshot->'currency'->>'code' as currency, r.snapshot->>'total' as total,
           coalesce((select m.occurred_on from lgx.shipment_milestone m where m.shipment_id = s.id and m.kind = 'departed'),
                    (select m.occurred_on from lgx.shipment_milestone m where m.shipment_id = s.id and m.kind = 'leo'))::text as shipped_on,
           coalesce((select sum((a->>'amountFc')::numeric) from ord.remittance x, jsonb_array_elements(x.allocations) a
                     where a->>'shipmentId' = s.id::text), 0)::text as realised
    from lgx.shipment s
    join ord.sales_order so on so.id = s.sales_order_id
    join ord.proforma_invoice p on p.id = so.proforma_id
    join sales.quotation q on q.id = p.quotation_id
    join sales.quotation_revision r on r.quotation_id = q.id and r.revision = q.revision
    join sales.opportunity o on o.id = q.opportunity_id
    join mdm.buyer b on b.id = o.buyer_id
    where true ${opts.ownOnly && c.scope === 'own' ? sql`and b.owner_id = ${c.userId}` : sql``}
      ${ids ? sql`and s.id in (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})` : sql``}
    order by s.created_at desc limit 500`);
  const cache = new Map<string, number>();
  return Promise.all(rows.rows.map(async (r) => {
    const st = realisation(r.total ?? '0', r.realised, r.shipped_on, today(), await periodMonths(r.shipped_on, r.currency, cache));
    return { raw: r, st };
  }));
}

/**
 * Two deadline clocks per shipped invoice (6.3.6): realise the proceeds by the FEMA due date, and the Reg 13 date a
 * year after it, past which further exports need full advance or an irrevocable LC. Both close once fully paid.
 */
export async function syncRealisationClocks(shipmentIds: string[]) {
  if (!shipmentIds.length) return;
  for (const { raw: r, st } of await registerRows({ shipmentIds })) {
    const open = st.dueOn && st.status !== 'realised' ? st.dueOn : null;
    const owed = `${r.currency ?? ''} ${st.outstandingFc}`;
    await upsertExpiryClock({
      subjectType: 'lgx.shipment.realisation', subjectId: r.id, title: `${r.number}: realise ${owed} from ${r.buyer}`, dueDate: open,
      ownerId: r.owner_id, warnDays: [60, 30, 7], nextAction: 'Collect the payment, or ask your AD bank to extend the period',
    });
    await upsertExpiryClock({
      subjectType: 'lgx.shipment.fema_reg13', subjectId: r.id, title: `${r.number}: a year past the realisation date`,
      dueDate: open && addMonths(open, 12), ownerId: r.owner_id, warnDays: [60, 30],
      nextAction: 'If still unpaid, further exports only against full advance or an irrevocable LC (FEMA Reg 13)',
    });
  }
}

@Controller('v1/finance') @Can('finance.read')
export class FinanceController {
  /**
   * Realisation register (6.3.5–6.3.7): every shipment with its invoice value (the accepted quote), the date it
   * shipped (departure, else LEO), what buyers' remittances have paid against it, and the FEMA due date.
   */
  @Get('realisation')
  async register(): Promise<RealisationRow[]> {
    return (await registerRows({ ownOnly: true })).map(({ raw: r, st }) => ({
      shipmentId: r.id, shipmentNumber: r.number, salesOrderNumber: r.so_number, buyerName: r.buyer, currency: r.currency ?? '',
      invoiceFc: new Dec(r.total ?? '0').toFixed(2), realisedFc: new Dec(r.realised).toFixed(2), outstandingFc: st.outstandingFc,
      shippedOn: r.shipped_on, dueOn: st.dueOn, daysLeft: st.daysLeft, status: st.status,
    }));
  }

  /** FEMA Reg 13 caution: shipments unpaid more than a year past their realisation date. While any exist, ship only against full advance or LC. */
  @Get('caution')
  async caution() {
    const rows = await db().execute<{ number: string }>(sql`
      select s.number from core.clock k join lgx.shipment s on s.id = k.subject_id
      where k.subject_type = 'lgx.shipment.fema_reg13' and k.status = 'breached' order by s.number`);
    return { restricted: rows.rows.length > 0, shipments: rows.rows.map((r) => r.number) };
  }

  @Get('remittances')
  async remittances(): Promise<RemittanceRow[]> {
    const rows = await db().execute<{
      id: string; received_on: string; currency: string; amount_fc: string; inr_rate: string; bank_charges_fc: string; reference: string;
      irm_number: string | null; allocated: string; shipments: string[] | null;
    }>(sql`
      select x.id, x.received_on::text, x.currency, x.amount_fc::text, x.inr_rate::text, x.bank_charges_fc::text, x.reference, x.irm_number,
             coalesce((select sum((a->>'amountFc')::numeric) from jsonb_array_elements(x.allocations) a), 0)::text as allocated,
             (select array_agg(s.number order by s.number) from jsonb_array_elements(x.allocations) a join lgx.shipment s on s.id::text = a->>'shipmentId') as shipments
      from ord.remittance x order by x.received_on desc, x.created_at desc limit 500`);
    return rows.rows.map((r) => ({
      id: r.id, receivedOn: r.received_on, currency: r.currency, amountFc: new Dec(r.amount_fc).toFixed(2), inrRate: r.inr_rate,
      amountInr: new Dec(r.amount_fc).times(r.inr_rate).toFixed(2), bankChargesFc: new Dec(r.bank_charges_fc).toFixed(2), reference: r.reference,
      irmNumber: r.irm_number, allocatedFc: new Dec(r.allocated).toFixed(2),
      unallocatedFc: new Dec(r.amount_fc).minus(r.allocated).minus(r.bank_charges_fc).toFixed(2), shipments: r.shipments ?? [],
    }));
  }

  /** Records a remittance; each allocation must be to a visible shipment in the same currency and within what it still owes. */
  @Post('remittances') @Can('finance.read', 'finance.write')
  async record(@Body() body: unknown) {
    const input = RemittanceSchema.parse(body);
    if (input.allocations.length) {
      const open = new Map((await this.register()).map((r) => [r.shipmentId, r]));
      for (const a of input.allocations) {
        const s = open.get(a.shipmentId);
        if (!s) throw badRequest('Allocate only to your shipments', { allocations: 'Unknown shipment' });
        if (s.currency !== input.currency) throw badRequest(`${s.shipmentNumber} is invoiced in ${s.currency}, not ${input.currency}`, { allocations: 'Currency differs' });
        if (new Dec(a.amountFc).gt(s.outstandingFc)) throw badRequest(`${s.shipmentNumber} has only ${s.currency} ${s.outstandingFc} outstanding`, { allocations: 'More than outstanding' });
      }
    }
    const c = ctx();
    const id = uuidv7();
    await db().insert(remittance).values({
      id, tenant_id: c.tenantId!, received_on: input.receivedOn, currency: input.currency, amount_fc: input.amountFc, inr_rate: input.inrRate,
      bank_charges_fc: input.bankChargesFc, reference: input.reference, irm_number: input.irmNumber || null, allocations: input.allocations,
      created_by: c.userId, updated_by: c.userId,
    });
    await emit({ type: 'ord.remittance.recorded', aggregateType: 'ord.remittance', aggregateId: id, payload: { shipments: input.allocations.length } });
    await syncRealisationClocks([...new Set(input.allocations.map((a) => a.shipmentId))]);
    return { id };
  }
}
