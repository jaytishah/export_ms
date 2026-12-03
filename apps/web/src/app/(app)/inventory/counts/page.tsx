'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { StockCountRow } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';

const tone = { open: 'accent', posted: 'ok', cancelled: 'neutral' } as const;

export default function CountsPage() {
  const { data: me } = useMe();
  const router = useRouter();
  const counts = useQuery({ queryKey: ['/v1/inventory/counts'], queryFn: () => api<StockCountRow[]>('/v1/inventory/counts') });
  const [locationId, setLocationId] = useState<string | null>(null);
  const [tolerancePct, setTolerance] = useState('0.5');
  const open = useMutation({
    mutationFn: () => api<{ id: string }>('/v1/inventory/counts', { method: 'POST', json: { locationId, tolerancePct } }),
    onSuccess: ({ id }) => router.push(`/inventory/counts/${id}`),
  });
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/inventory" className="hover:underline">Stock</Link>} title="Stock counts">
        <p className="mt-0.5 text-[13px] text-muted">Count what is physically at a location against the book. Differences post as adjustments; large ones need an approval.</p>
      </PageHeader>
      {me?.permissions.includes('inventory.write') && (
        <Card title="Start a count">
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
            <Field label="Location" htmlFor="c-loc"><RefPicker id="c-loc" refKind="location" value={locationId} onChange={(v) => setLocationId(v)} /></Field>
            <Field label="Tolerance %" htmlFor="c-tol"><Input id="c-tol" inputMode="decimal" value={tolerancePct} onChange={(e) => setTolerance(e.target.value)} /></Field>
            <Button type="submit" variant="primary" busy={open.isPending} disabled={!locationId}>Open count sheet</Button>
          </form>
          <p className="mt-2 text-xs text-muted">The sheet lists every product and batch in stock there, with the book quantity frozen now.</p>
          <ErrorNote error={open.error} />
        </Card>
      )}
      <Card flush>
        {counts.isPending ? <Spinner /> : <ErrorNote error={counts.error} />}
        {counts.data && (counts.data.length === 0 ? <p className="p-4 text-[13px] text-muted">No counts yet.</p> : (
          <table className="w-full text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted"><tr>
              <th scope="col" className="px-3 py-2">Opened</th><th scope="col" className="px-3 py-2">Location</th>
              <th scope="col" className="px-3 py-2 text-right">Counted</th><th scope="col" className="px-3 py-2">Status</th><th scope="col" className="px-3 py-2">Posted</th></tr></thead>
            <tbody className="divide-y divide-line">
              {counts.data.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2"><Link className="font-medium text-accent-700 hover:underline" href={`/inventory/counts/${c.id}`}>{fmtDate(c.createdAt)}</Link></td>
                  <td className="px-3 py-2">{c.locationName}</td>
                  <td className="tnum px-3 py-2 text-right">{c.counted} / {c.lines}</td>
                  <td className="px-3 py-2"><Badge tone={tone[c.status]}>{c.status}</Badge></td>
                  <td className="px-3 py-2">{c.postedAt ? fmtDate(c.postedAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </Card>
    </div>
  );
}
