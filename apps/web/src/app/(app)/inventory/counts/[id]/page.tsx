'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { StockCountView } from '@jahaaz/shared';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

export default function CountSheetPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/v1/inventory/counts/${id}`;
  const qc = useQueryClient();
  const { data: me } = useMe();
  const sheet = useQuery({ queryKey: [path], queryFn: () => api<StockCountView>(path) });
  const [entries, setEntries] = useState<Record<string, string>>({});
  const [approvalNote, setApprovalNote] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: [path] });
  const save = useMutation({
    mutationFn: (version: number) => api(`${path}/lines`, { method: 'POST', json: { version, lines: Object.entries(entries).filter(([, v]) => v.trim()).map(([lineId, countedQty]) => ({ lineId, countedQty: countedQty.trim() })) } }),
    onSuccess: () => { setEntries({}); void refresh(); },
  });
  const post = useMutation({ mutationFn: (version: number) => api(`${path}/post`, { method: 'POST', json: { version, approvalNote: approvalNote || undefined } }), onSuccess: refresh });
  const cancel = useMutation({ mutationFn: (version: number) => api(`${path}/cancel`, { method: 'POST', json: { version } }), onSuccess: refresh });
  if (sheet.isPending) return <Spinner />;
  if (!sheet.data) return <ErrorNote error={sheet.error} />;
  const s = sheet.data;
  const editable = s.status === 'open' && !!me?.permissions.includes('inventory.write');
  const pending = Object.values(entries).some((v) => v.trim());

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/inventory/counts" className="hover:underline">Stock counts</Link>} title={`Count at ${s.locationName}`}
        actions={<Badge tone={s.status === 'open' ? 'accent' : s.status === 'posted' ? 'ok' : 'neutral'}>{s.status}</Badge>}>
        <p className="mt-0.5 text-[13px] text-muted">Opened {fmtDate(s.createdAt)} · tolerance {s.tolerancePct}%{s.note ? ` · ${s.note}` : ''}</p>
      </PageHeader>
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><DocField label="Lines" value={String(s.summary.lines)} /></Card>
        <Card><DocField label="Counted" value={String(s.summary.counted)} /></Card>
        <Card><DocField label="With a difference" value={String(s.summary.withVariance)} /></Card>
        <Card><DocField label="Need approval" value={<span className={s.summary.needApproval ? 'text-warn' : ''}>{s.summary.needApproval}</span>} /></Card>
      </div>
      <ErrorNote error={save.error ?? post.error ?? cancel.error} />

      <Card flush>
        <table className="w-full text-left text-[13px]">
          <thead className="bg-paper text-xs text-muted"><tr>
            <th scope="col" className="px-3 py-2">Product</th><th scope="col" className="px-3 py-2">Batch</th><th scope="col" className="px-3 py-2 text-right">Book</th>
            <th scope="col" className="px-3 py-2 text-right">Counted</th><th scope="col" className="px-3 py-2 text-right">Difference</th></tr></thead>
          <tbody className="divide-y divide-line">
            {s.lines.map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2">{l.description}<span className="block text-xs text-muted">{l.sku}</span></td>
                <td className="px-3 py-2">{l.batch ?? '—'}</td>
                <td className="tnum px-3 py-2 text-right">{fmtQuantity(l.bookQty)} {l.unit}</td>
                <td className="px-3 py-2 text-right">
                  {editable
                    ? <Input aria-label={`Counted ${l.sku} ${l.batch ?? ''}`} inputMode="decimal" className="ml-auto w-28 text-right" placeholder={l.countedQty ?? ''} value={entries[l.id] ?? ''} onChange={(e) => setEntries({ ...entries, [l.id]: e.target.value })} />
                    : <span className="tnum">{l.countedQty === null ? '—' : fmtQuantity(l.countedQty)}</span>}
                </td>
                <td className="tnum px-3 py-2 text-right">
                  {l.variance === null ? '—' : <>{l.variance.startsWith('-') ? '' : l.variance === '0' ? '' : '+'}{fmtQuantity(l.variance)}{l.variancePct && <span className="text-xs text-muted"> ({l.variancePct}%)</span>}
                    {l.needsApproval && <Badge tone="warn" className="ml-1">Approve</Badge>}</>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {editable && (
        <Card>
          <div className="flex flex-wrap items-end gap-2">
            <Button busy={save.isPending} disabled={!pending} onClick={() => save.mutate(s.version)}>Save counts</Button>
            <Field className="min-w-72 flex-1" label={s.summary.needApproval ? 'Approval (required: who approved and why)' : 'Approval note'} htmlFor="c-appr">
              <Input id="c-appr" value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} />
            </Field>
            <Button variant="primary" busy={post.isPending} disabled={pending || s.summary.counted === 0} onClick={() => post.mutate(s.version)}>Post differences</Button>
            <Button busy={cancel.isPending} onClick={() => cancel.mutate(s.version)}>Cancel count</Button>
          </div>
          {pending && <p className="mt-2 text-xs text-muted">Save the counts before posting.</p>}
        </Card>
      )}
      {s.approvalNote && <p className="text-[13px]"><span className="text-muted">Approved: </span>{s.approvalNote}</p>}
    </div>
  );
}
