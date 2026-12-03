import { Dec, type IncentiveEstimate as Estimate } from '@jahaaz/shared';
import { Badge } from '@/components/ui';
import { fmtAmount, fmtDate } from '@/lib/format';

/** RoDTEP and drawback the quote would earn (6.4.1) at today's rule rates, in INR, with each rate's source. */
export function IncentiveEstimate({ estimate, validUntil }: { estimate: Estimate; validUntil: string }) {
  const rows = estimate.lines.flatMap((l) => ([['RoDTEP', l.rodtep], ['Duty drawback', l.drawback]] as const)
    .flatMap(([scheme, r]) => (r ? [{ key: `${l.lineId}-${scheme}`, scheme, sku: l.sku, hsCode: l.hsCode, fobInr: l.fobInr, r }] : [])));
  if (!rows.length) return <p className="text-[13px] text-muted">No RoDTEP or drawback rate is on file for these HS codes.</p>;
  const total = new Dec(estimate.totals.rodtepInr).plus(estimate.totals.drawbackInr).toFixed(2);
  const lapsing = rows.find((x) => x.r.endsBeforeValidity);
  return (
    <section aria-label="Export incentives estimate" className="overflow-hidden rounded-md border border-line">
      <div className="flex items-baseline justify-between gap-2 border-b border-line bg-paper px-3 py-2">
        <h3 className="text-[13px] font-semibold">Export incentives (estimate)</h3>
        <span className="tnum text-[13px] font-semibold">₹ {fmtAmount(total, 2)}</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((x) => (
          <li key={x.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-[13px]">
            <span className="min-w-0">
              <span className="font-medium">{x.scheme}</span>{' '}
              <span className="text-muted">{x.r.ratePct}% of FOB ₹ {fmtAmount(x.fobInr, 2)} · {x.sku} · <span className="ref">{x.hsCode}</span></span>
              {x.r.cappedBy === 'unit_cap' && <span className="text-muted"> · capped per unit</span>}
              <span className="block text-xs text-muted">{x.r.source}{x.r.validTo ? ` · ends ${fmtDate(x.r.validTo)}` : ''}</span>
            </span>
            <span className="flex items-center gap-2">
              {x.r.isSample && <Badge tone="warn">Sample rate</Badge>}
              <span className="tnum font-medium">₹ {fmtAmount(x.r.amountInr, 2)}</span>
            </span>
          </li>
        ))}
      </ul>
      {lapsing && (
        <p className="border-t border-warn/40 bg-warn-50 px-3 py-2 text-[13px]" role="status">
          {lapsing.scheme} ends on {fmtDate(lapsing.r.validTo!)}, before this quote expires ({fmtDate(validUntil)}). Shipments after the end date earn none unless it is extended.
        </p>
      )}
    </section>
  );
}
