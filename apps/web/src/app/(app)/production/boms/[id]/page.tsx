'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { BomView } from '@jahaaz/shared';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

type Item = { productId: string; quantity: string; sku: string; description: string; unit: string };
interface Explosion { bought: Item[]; made: Item[] }
const tone = { draft: 'neutral', active: 'ok', superseded: 'warn' } as const;

export default function BomPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/v1/production/boms/${id}`;
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !!me?.permissions.includes('production.write');
  const bom = useQuery({ queryKey: [path], queryFn: () => api<BomView>(path) });
  const activate = useMutation({ mutationFn: () => api(`${path}/activate`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: [path] }) });
  const [qty, setQty] = useState('');
  const explode = useMutation({ mutationFn: () => api<Explosion>(`${path}/explode${qs({ qty })}`) });
  if (bom.isPending) return <Spinner />;
  if (!bom.data) return <ErrorNote error={bom.error} />;
  const b = bom.data;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader eyebrow={<Link href="/production/boms" className="hover:underline">Bills of materials</Link>} title={`${b.description} · v${b.version}`}
        actions={<Badge tone={tone[b.status]}>{b.status}</Badge>}>
        <p className="mt-0.5 text-[13px] text-muted">{b.sku}</p>
      </PageHeader>
      <ErrorNote error={activate.error} />
      <Card>
        <div className="grid grid-cols-3 gap-3">
          <DocField label="Makes" value={`${fmtQuantity(b.outputQty)} ${b.unit}`} />
          <DocField label="Process scrap" value={`${b.scrapPct}%`} />
          <DocField label="Components" value={String(b.lines.length)} />
        </div>
        <table className="mt-4 w-full text-left text-[13px]">
          <thead className="bg-paper text-xs text-muted"><tr>
            <th scope="col" className="px-3 py-2">Component</th><th scope="col" className="px-3 py-2 text-right">Quantity</th>
            <th scope="col" className="px-3 py-2 text-right">Scrap</th><th scope="col" className="px-3 py-2">Substitute</th></tr></thead>
          <tbody className="divide-y divide-line">
            {b.lines.map((l) => (
              <tr key={l.componentId}>
                <td className="px-3 py-2">{l.description}<span className="block text-xs text-muted">{l.sku}{l.hasBom && ' · sub-assembly'}</span></td>
                <td className="tnum px-3 py-2 text-right">{fmtQuantity(l.quantity)} {l.unit}</td>
                <td className="tnum px-3 py-2 text-right">{l.scrapPct}%</td>
                <td className="px-3 py-2">{l.substituteSku ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {b.note && <p className="mt-3 text-[13px]"><span className="text-muted">Note </span>{b.note}</p>}
        {canWrite && (
          <div className="mt-4 flex gap-2 border-t border-line pt-3">
            {b.status === 'draft' && <Button variant="primary" busy={activate.isPending} onClick={() => activate.mutate()}>Activate this version</Button>}
            <Link href={`/production/boms/new?from=${b.id}`} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[13px] hover:bg-navy-100/60">Copy to new version</Link>
          </div>
        )}
      </Card>

      <Card title="What does a batch need?">
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); explode.mutate(); }}>
          <Field label={`Quantity to make (${b.unit})`} htmlFor="exp-qty"><Input id="exp-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
          <Button type="submit" busy={explode.isPending} disabled={!/[1-9]/.test(qty)}>Explode</Button>
        </form>
        <ErrorNote error={explode.error} />
        {explode.data && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2 text-[13px]">
            <div><h3 className="mb-1 font-semibold">Bought-in materials</h3>
              <ul className="space-y-0.5">{explode.data.bought.map((x) => <li key={x.productId} className="flex justify-between gap-2"><span>{x.sku} · {x.description}</span><span className="tnum">{fmtQuantity(x.quantity)} {x.unit}</span></li>)}</ul></div>
            <div><h3 className="mb-1 font-semibold">Sub-assemblies to make first</h3>
              {explode.data.made.length ? <ul className="space-y-0.5">{explode.data.made.map((x) => <li key={x.productId} className="flex justify-between gap-2"><span>{x.sku} · {x.description}</span><span className="tnum">{fmtQuantity(x.quantity)} {x.unit}</span></li>)}</ul> : <p className="text-muted">None, single-level BOM.</p>}</div>
          </div>
        )}
      </Card>
    </div>
  );
}
