import { Body, Controller, Get, Post } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Dec, RemittanceSchema, realisation, type RealisationRow, type RemittanceRow } from '@jahaaz/shared';
import { resolveRule } from '../core/clocks';
import { ctx, db } from '../core/context';
import { badRequest } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { remittance } from '../db/schema';

const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** FEMA realisation period in months: tenant rule `realisation_period` if set, else 15 (SAMPLE: verify the current RBI limit). */
async function periodMonths() {
  const r = await resolveRule<{ months: number }>('realisation_period', 'default', today());
  return r?.value.months ?? 15;
}

@Controller('v1/finance') @Can('finance.read')
export class FinanceController {
  /**
   * Realisation register (6.3.5–6.3.7): every shipment with its invoice value (the accepted quote), the date it
   * shipped (departure, else LEO), what buyers' remittances have paid against it, and the FEMA due date.
   */
  @Get('realisation')
  async register(): Promise<RealisationRow[]> {
    const c = ctx();
    const rows = await db().execute<{
      id: string; number: string; so_number: string; buyer: string; currency: string | null; total: string | null; shipped_on: string | null; realised: string;
    }>(sql`
      select s.id, s.number, so.number as so_number, b.legal_name as buyer,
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
      where true ${c.scope === 'own' ? sql`and b.owner_id = ${c.userId}` : sql``}
      order by s.created_at desc limit 500`);
    const months = await periodMonths();
    return rows.rows.map((r) => {
      const invoice = r.total ?? '0';
      const st = realisation(invoice, r.realised, r.shipped_on, today(), months);
      return {
        shipmentId: r.id, shipmentNumber: r.number, salesOrderNumber: r.so_number, buyerName: r.buyer, currency: r.currency ?? '',
        invoiceFc: new Dec(invoice).toFixed(2), realisedFc: new Dec(r.realised).toFixed(2), outstandingFc: st.outstandingFc,
        shippedOn: r.shipped_on, dueOn: st.dueOn, daysLeft: st.daysLeft, status: st.status,
      };
    });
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
    return { id };
  }
}
