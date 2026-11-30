import type { CommercialSnapshot } from '@jahaaz/shared';
import { fmtAmount, fmtQuantity } from '@/lib/format';

export function CommercialLines({ snapshot, totalLabel = 'Quote total' }: { snapshot: CommercialSnapshot; totalLabel?: string }) {
  return (
    <div className="overflow-x-auto rounded-md border border-line print:overflow-visible">
      <table className="w-full min-w-[560px] text-left text-[13px]">
        <thead className="bg-paper text-xs text-muted">
          <tr>
            <th scope="col" className="px-3 py-2">Product</th>
            <th scope="col" className="px-3 py-2 text-right">Quantity</th>
            <th scope="col" className="px-3 py-2 text-right">Unit price</th>
            <th scope="col" className="px-3 py-2 text-right">Amount ({snapshot.currency.code})</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {snapshot.lines.map((line) => (
            <tr key={line.lineId} className="print:break-inside-avoid">
              <td className="px-3 py-2"><div>{line.description}</div><div className="font-mono text-xs text-muted">{line.sku}</div></td>
              <td className="whitespace-nowrap px-3 py-2 text-right tnum">{fmtQuantity(line.quantity)} {line.unit}</td>
              <td className="px-3 py-2 text-right tnum">{fmtAmount(line.unitPrice, 4)}</td>
              <td className="px-3 py-2 text-right tnum">{fmtAmount(line.amount, snapshot.currency.decimals)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-line bg-paper font-semibold print:table-row-group">
          <tr>
            <th scope="row" colSpan={3} className="px-3 py-2 text-right">{totalLabel}</th>
            <td className="whitespace-nowrap px-3 py-2 text-right tnum">{snapshot.currency.code} {fmtAmount(snapshot.total, snapshot.currency.decimals)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
