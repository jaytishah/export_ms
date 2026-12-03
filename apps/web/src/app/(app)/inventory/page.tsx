'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReorderSuggestion, StockBalance } from '@jahaaz/shared';
import { Card, Empty, ErrorNote, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { StockActions } from './stock-actions';

export default function StockPage() {
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const allowed = !!me?.permissions.includes('inventory.read');
  const stock = useQuery({ queryKey: ['stock', q], queryFn: () => api<StockBalance[]>(`/v1/inventory/stock${qs({ q })}`), enabled: allowed });
  const reorder = useQuery({ queryKey: ['stock-reorder'], queryFn: () => api<ReorderSuggestion[]>('/v1/inventory/reorder'), enabled: allowed });
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view stock.')} />;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Stock on hand" actions={<Link href="/inventory/counts" className="inline-flex h-8 items-center rounded-md border border-line bg-white px-3 text-[13px] font-medium hover:bg-navy-100/60">Stock counts</Link>}><p className="mt-0.5 text-[13px] text-muted">Balances from the stock ledger by product, location and batch. Receipts post here when goods are accepted.</p></PageHeader>
      {!!reorder.data?.length && (
        <Card flush className="overflow-x-auto" title={`Reorder suggestions · ${reorder.data.length}`}
          actions={me?.permissions.includes('purchase.write') && <Link href="/purchasing/new?from=reorder" className="text-[13px] font-medium text-accent-700 hover:underline">Draft a purchase order for these</Link>}>
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted">
              <tr><th scope="col" className="px-4 py-2">Product</th><th scope="col" className="px-4 py-2 text-right">On hand</th><th scope="col" className="px-4 py-2 text-right">On order</th><th scope="col" className="px-4 py-2 text-right">Reorder level</th><th scope="col" className="px-4 py-2 text-right">Suggested order</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {reorder.data.map((r) => (
                <tr key={r.productId}>
                  <td className="px-4 py-2.5">{r.sku}<span className="block text-xs text-muted">{r.description}</span></td>
                  <td className="tnum px-4 py-2.5 text-right text-warn">{fmtQuantity(r.onHand)}</td>
                  <td className="tnum px-4 py-2.5 text-right">{fmtQuantity(r.onOrder)}</td>
                  <td className="tnum px-4 py-2.5 text-right">{fmtQuantity(r.reorderLevel)}</td>
                  <td className="tnum px-4 py-2.5 text-right font-medium">{fmtQuantity(r.suggestedQty)} {r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Input className="max-w-xs" aria-label="Search stock" placeholder="Search SKU or product" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={stock.error} />
      {stock.isPending ? <Spinner /> : !stock.data?.length ? <Card><Empty title="No stock yet">Stock arrives when goods are received against a purchase order that has been sent to the supplier. See <Link className="font-medium text-accent-700 hover:underline" href="/purchasing">Purchasing</Link>.</Empty></Card> : (
        <Card flush className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted">
              <tr><th scope="col" className="px-4 py-2">Product</th><th scope="col" className="px-4 py-2">Location</th><th scope="col" className="px-4 py-2">Batch</th><th scope="col" className="px-4 py-2 text-right">On hand</th><th scope="col" className="px-4 py-2 text-right">Reserved</th><th scope="col" className="px-4 py-2 text-right">Available</th><th scope="col" className="sr-only">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stock.data.map((row) => (
                <tr key={`${row.productId}-${row.locationId}-${row.batch ?? ''}`}>
                  <td className="px-4 py-2.5">{row.sku}<span className="block text-xs text-muted">{row.description}</span></td>
                  <td className="px-4 py-2.5">{row.locationName}</td>
                  <td className="px-4 py-2.5">{row.batch ?? '—'}</td>
                  <td className="tnum px-4 py-2.5 text-right">{fmtQuantity(row.quantity)}</td>
                  <td className="tnum px-4 py-2.5 text-right text-muted">{/[1-9]/.test(row.reserved) ? fmtQuantity(row.reserved) : '—'}</td>
                  <td className="tnum px-4 py-2.5 text-right font-medium">{fmtQuantity(row.available)} {row.unit}</td>
                  <td className="px-4 py-2.5"><StockActions row={row} canWrite={!!me?.permissions.includes('inventory.write')} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
