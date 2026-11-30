'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { StockBalance } from '@jahaaz/shared';
import { Card, Empty, ErrorNote, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

export default function StockPage() {
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const allowed = !!me?.permissions.includes('inventory.read');
  const stock = useQuery({ queryKey: ['stock', q], queryFn: () => api<StockBalance[]>(`/v1/inventory/stock${qs({ q })}`), enabled: allowed });
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view stock.')} />;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Stock on hand"><p className="mt-0.5 text-[13px] text-muted">Balances from the stock ledger by product, location and batch. Receipts post here when goods are accepted.</p></PageHeader>
      <Input className="max-w-xs" aria-label="Search stock" placeholder="Search SKU or product" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={stock.error} />
      {stock.isPending ? <Spinner /> : !stock.data?.length ? <Empty title="No stock yet" /> : (
        <Card flush className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted">
              <tr><th scope="col" className="px-4 py-2">Product</th><th scope="col" className="px-4 py-2">Location</th><th scope="col" className="px-4 py-2">Batch</th><th scope="col" className="px-4 py-2 text-right">Quantity</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {stock.data.map((row) => (
                <tr key={`${row.productId}-${row.locationId}-${row.batch ?? ''}`}>
                  <td className="px-4 py-2.5">{row.sku}<span className="block text-xs text-muted">{row.description}</span></td>
                  <td className="px-4 py-2.5">{row.locationName}</td>
                  <td className="px-4 py-2.5">{row.batch ?? '—'}</td>
                  <td className="tnum px-4 py-2.5 text-right">{fmtQuantity(row.quantity)} {row.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
