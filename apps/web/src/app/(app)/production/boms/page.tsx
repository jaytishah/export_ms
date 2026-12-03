'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Empty, ErrorNote, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

interface BomRow { id: string; sku: string; description: string; version: number; status: 'draft' | 'active' | 'superseded'; outputQty: string; components: number }
const tone = { draft: 'neutral', active: 'ok', superseded: 'warn' } as const;

export default function BomsPage() {
  const { data: me } = useMe();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['boms', q], queryFn: () => api<BomRow[]>(`/v1/production/boms${qs({ q })}`) });
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/production" className="hover:underline">Work orders</Link>} title="Bills of materials"
        actions={me?.permissions.includes('production.write') && (
          <Link href="/production/boms/new" className="inline-flex h-8 items-center rounded-md bg-accent-700 px-3 text-[13px] font-medium text-white hover:bg-accent-800">New BOM</Link>
        )}>
        <p className="mt-0.5 text-[13px] text-muted">Versioned recipes. Exactly one version per product is active; work orders keep the version they were made with.</p>
      </PageHeader>
      <Input className="max-w-xs" aria-label="Search BOMs" placeholder="Search SKU or product" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={list.error} />
      {list.isPending ? <Spinner /> : !list.data?.length ? <Card><Empty title="No bills of materials yet">Add the components that make one batch of a product, then activate it.</Empty></Card> : (
        <Card flush>
          <table className="w-full text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted"><tr>
              <th scope="col" className="px-3 py-2">Product</th><th scope="col" className="px-3 py-2">Version</th>
              <th scope="col" className="px-3 py-2 text-right">Makes</th><th scope="col" className="px-3 py-2 text-right">Components</th><th scope="col" className="px-3 py-2">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {list.data.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2"><Link className="font-medium text-accent-700 hover:underline" href={`/production/boms/${b.id}`}>{b.description}</Link><span className="block text-xs text-muted">{b.sku}</span></td>
                  <td className="px-3 py-2">v{b.version}</td>
                  <td className="tnum px-3 py-2 text-right">{fmtQuantity(b.outputQty)}</td>
                  <td className="tnum px-3 py-2 text-right">{b.components}</td>
                  <td className="px-3 py-2"><Badge tone={tone[b.status]}>{b.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
