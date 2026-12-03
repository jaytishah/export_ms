import { sql } from 'drizzle-orm';
import { resolveRule, upsertExpiryClock } from '../core/clocks';
import { db } from '../core/context';

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * GST 0.1% merchant export (Notification 40/2017-CT(Rate)): goods bought at 0.1% must be exported within the rule's
 * days (90) of the supplier invoice. One clock per such purchase order, from its first receipt, closed once the
 * linked sales order ships (LEO or departure).
 */
export async function syncMerchantExportClock(poId: string) {
  const [row] = (await db().execute<{ number: string; first: string | null; shipped: boolean; owner: string | null }>(sql`
    select po.number, po.created_by as owner,
           (select min(gr.received_on) from inv.goods_receipt gr where gr.purchase_order_id = po.id)::text as first,
           exists (select 1 from lgx.shipment s join lgx.shipment_milestone m on m.shipment_id = s.id
                   where s.sales_order_id = po.sales_order_id and m.kind in ('leo', 'departed')) as shipped
    from ord.purchase_order po
    where po.id = ${poId} and exists (select 1 from ord.purchase_order_line l where l.purchase_order_id = po.id and l.gst_pct = 0.1)`)).rows;
  if (!row) return;
  const rule = row.first ? await resolveRule<{ days: number }>('merchant_export_window', 'gst_0_1pct', row.first) : null;
  await upsertExpiryClock({
    subjectType: 'ord.purchase_order.merchant_export', subjectId: poId, title: `${row.number}: export the goods bought at 0.1% GST`,
    dueDate: row.first && !row.shipped ? addDays(row.first, rule?.value.days ?? 90) : null, ownerId: row.owner, warnDays: [30, 7],
    nextAction: 'Ship by this date (LEO); after it the 0.1% concession is lost and full GST is payable',
  });
}

/** Re-check the merchant-export clocks of every purchase order behind a shipment's sales order. */
export async function syncMerchantClocksForShipment(shipmentId: string) {
  const rows = await db().execute<{ id: string }>(sql`
    select po.id from ord.purchase_order po join lgx.shipment s on s.sales_order_id = po.sales_order_id where s.id = ${shipmentId}`);
  for (const r of rows.rows) await syncMerchantExportClock(r.id);
}
