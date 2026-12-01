'use client';

import { useState } from 'react';
import { Dec, threeWayMatch, type MatchIssue, type PurchaseOrderView } from '@jahaaz/shared';
import { Badge, Card, Input } from '@/components/ui';
import { fmtAmount, fmtQuantity } from '@/lib/format';

const ISSUE: Record<MatchIssue, string> = {
  not_received: 'Nothing received yet', billed_above_received: 'Billed more than received', billed_above_ordered: 'Billed more than ordered',
  rate_above_po: 'Rate above PO', rate_below_po: 'Rate below PO',
};

/** Accepted quantity per PO line: received less rejects recorded against the same SKU. */
function acceptedByLine(o: PurchaseOrderView): string[] {
  const rejected = new Map<string, Dec>();
  for (const r of o.receipts) for (const l of r.lines) rejected.set(l.sku, (rejected.get(l.sku) ?? new Dec(0)).plus(l.rejectedQty));
  // ponytail: rejects are known per SKU, not per PO line; a PO listing one SKU twice takes them all on its first line.
  const used = new Set<string>();
  return o.lines.map((l) => {
    const less = used.has(l.sku) ? new Dec(0) : (rejected.get(l.sku) ?? new Dec(0));
    used.add(l.sku);
    return Dec.max(new Dec(l.receivedQty).minus(less), 0).toString();
  });
}

/**
 * Three-way match (2.2.5): type what the supplier's invoice bills per line and see, before paying, whether it
 * agrees with the PO rate and the accepted receipt quantity. Nothing is saved.
 */
export function InvoiceCheck({ order }: { order: PurchaseOrderView }) {
  const accepted = acceptedByLine(order);
  const [billed, setBilled] = useState(() => order.lines.map((l, i) => ({ qty: accepted[i]!, rate: l.unitPrice })));
  const [qtyPct, setQtyPct] = useState('0');
  const [ratePct, setRatePct] = useState('0');
  const valid = (v: string) => /^\d+(\.\d+)?$/.test(v.trim());
  const ok = billed.every((b) => valid(b.qty) && valid(b.rate)) && valid(qtyPct) && valid(ratePct);
  const result = ok ? threeWayMatch(order.lines.map((l, i) => ({
    label: l.sku, orderedQty: l.quantity, poRate: l.unitPrice, receivedQty: accepted[i]!, invoicedQty: billed[i]!.qty.trim(), invoiceRate: billed[i]!.rate.trim(),
  })), { qtyPct: qtyPct.trim(), ratePct: ratePct.trim() }) : null;

  return (
    <Card title="Check a supplier invoice" actions={result && (
      <Badge tone={result.status === 'match' ? 'ok' : 'warn'}>{result.status === 'match' ? 'Matches PO and receipts' : `Review · ${fmtAmount(result.atRisk)} at risk`}</Badge>
    )}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="text-xs text-muted">
            <tr><th className="py-1">Item</th><th className="text-right">Ordered</th><th className="text-right">Accepted</th><th className="text-right">PO rate</th>
              <th className="px-2">Invoice quantity</th><th className="px-2">Invoice rate</th><th>Result</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {order.lines.map((l, i) => {
              const r = result?.lines[i];
              return (
                <tr key={l.lineId}>
                  <td className="py-1.5">{l.sku}</td>
                  <td className="tnum text-right">{fmtQuantity(l.quantity)}</td>
                  <td className="tnum text-right">{fmtQuantity(accepted[i]!)}</td>
                  <td className="tnum text-right">{fmtAmount(l.unitPrice, 4)}</td>
                  <td className="px-2"><Input aria-label={`Invoice quantity for ${l.sku}`} inputMode="decimal" value={billed[i]!.qty}
                    onChange={(e) => setBilled(billed.map((b, j) => (j === i ? { ...b, qty: e.target.value } : b)))} /></td>
                  <td className="px-2"><Input aria-label={`Invoice rate for ${l.sku}`} inputMode="decimal" value={billed[i]!.rate}
                    onChange={(e) => setBilled(billed.map((b, j) => (j === i ? { ...b, rate: e.target.value } : b)))} /></td>
                  <td className="text-xs">{!r ? '' : r.issues.length ? <span className="text-warn">{r.issues.map((x) => ISSUE[x]).join(', ')}</span> : <span className="text-ok">OK</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3 text-[13px]">
        <label className="flex flex-col gap-1 text-xs text-muted">Quantity tolerance %<Input className="w-24" inputMode="decimal" value={qtyPct} onChange={(e) => setQtyPct(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-xs text-muted">Rate tolerance %<Input className="w-24" inputMode="decimal" value={ratePct} onChange={(e) => setRatePct(e.target.value)} /></label>
        {!ok && <p className="text-bad" role="alert">Enter quantities, rates and tolerances as numbers.</p>}
      </div>
      <p className="mt-2 text-xs text-muted">Amounts are before GST. Pay only what was accepted at the PO rate; anything above that is at risk.</p>
    </Card>
  );
}
