'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { WORK_ORDER_STATUS_LABELS, type WorkOrderView } from '@jahaaz/shared';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';
const woTone = { draft: 'neutral', released: 'accent', completed: 'ok', cancelled: 'warn' } as const;

export default function WorkOrderPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/v1/production/work-orders/${id}`;
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !!me?.permissions.includes('production.write');
  const canMove = canWrite && !!me?.permissions.includes('inventory.write');
  const wo = useQuery({ queryKey: [path], queryFn: () => api<WorkOrderView>(path) });
  const refresh = () => qc.invalidateQueries({ queryKey: [path] });
  const act = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`${path}/status`, { method: 'POST', json: { ...body, version: wo.data!.version } }), onSuccess: refresh });
  const [reason, setReason] = useState('');
  if (wo.isPending) return <Spinner />;
  if (!wo.data) return <ErrorNote error={wo.error} />;
  const o = wo.data;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/production" className="hover:underline">Work orders</Link>} title={o.number}
        actions={<Badge tone={woTone[o.status]}>{WORK_ORDER_STATUS_LABELS[o.status]}</Badge>}>
        <p className="mt-0.5 text-[13px] text-muted">{o.description} · {o.sku}</p>
      </PageHeader>
      <ErrorNote error={act.error} />
      <Card>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <DocField label="Planned" value={`${fmtQuantity(o.plannedQty)} ${o.unit}`} />
          <DocField label="Made (good)" value={`${fmtQuantity(o.producedQty)} ${o.unit}`} />
          <DocField label="Scrap" value={`${fmtQuantity(o.scrapQty)} ${o.unit}`} />
          <DocField label="Yield" value={<span className={o.yield.flagged ? 'text-bad' : undefined}>{o.yield.yieldPct}%{o.yield.flagged ? ' · below tolerance' : ''}</span>} />
          <DocField label="Plant" value={o.locationName} />
          <DocField label="Due on" value={fmtDate(o.dueOn)} />
          <DocField label="BOM" value={<Link className="text-accent-700 hover:underline" href={`/production/boms/${o.bomId}`}>Version {o.bomVersion}</Link>} />
          <DocField label="For order" value={o.salesOrder?.number ?? '—'} />
        </div>
        {o.note && <p className="mt-3 text-[13px]"><span className="text-muted">Note </span>{o.note}</p>}
        {o.cancelReason && <p className="mt-3 text-[13px]"><span className="text-muted">Cancelled: </span>{o.cancelReason}</p>}
        {canWrite && (o.status === 'draft' || o.status === 'released') && (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-3">
            {o.status === 'draft' && <Button variant="primary" busy={act.isPending} onClick={() => act.mutate({ action: 'release' })}>Release to floor</Button>}
            <form className="ml-auto flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate({ action: 'cancel', reason }); }}>
              <Field label="Cancellation reason" htmlFor="wo-cancel"><Input id="wo-cancel" maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <Button type="submit" busy={act.isPending}>Cancel work order</Button>
            </form>
          </div>
        )}
      </Card>

      <Card title="Materials" flush>
        <table className="w-full text-left text-[13px]">
          <thead className="bg-paper text-xs text-muted"><tr>
            <th scope="col" className="px-3 py-2">Component</th><th scope="col" className="px-3 py-2 text-right">Required</th>
            <th scope="col" className="px-3 py-2 text-right">Issued</th><th scope="col" className="px-3 py-2 text-right">Short</th></tr></thead>
          <tbody className="divide-y divide-line">
            {o.materials.map((m) => (
              <tr key={m.productId}>
                <td className="px-3 py-2">{m.description}<span className="block text-xs text-muted">{m.sku}</span></td>
                <td className="tnum px-3 py-2 text-right">{fmtQuantity(m.requiredQty)} {m.unit}</td>
                <td className="tnum px-3 py-2 text-right">{fmtQuantity(m.issuedQty)}</td>
                <td className={`tnum px-3 py-2 text-right ${m.shortQty !== '0' ? 'font-medium text-warn' : 'text-muted'}`}>{fmtQuantity(m.shortQty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {o.status === 'released' && canMove && <IssueForm key={o.version} wo={o} onDone={refresh} />}
      </Card>

      <Card title="Output">
        {o.reports.length ? (
          <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
            {o.reports.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-x-4 px-3 py-2">
                <span className="tnum font-medium">{fmtQuantity(r.producedQty)} good</span>
                {r.scrapQty !== '0' && <span className="tnum text-warn">{fmtQuantity(r.scrapQty)} scrap · {r.scrapReason}</span>}
                {r.batch && <span className="text-muted">Batch {r.batch}</span>}
                <span className="ml-auto text-xs text-muted">{r.createdBy} · {fmtDateTime(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-muted">No output reported yet.</p>}
        {o.status === 'released' && canMove && <ReportForm key={o.version} wo={o} onDone={refresh} />}
      </Card>
    </div>
  );
}

function IssueForm({ wo, onDone }: { wo: WorkOrderView; onDone: () => void }) {
  const [rows, setRows] = useState(wo.materials.map((m) => ({ productId: m.productId, quantity: m.shortQty === '0' ? '' : m.shortQty, batch: '' })));
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = rows.filter((r) => /[1-9]/.test(r.quantity)).map((r) => ({ ...r, batch: r.batch || undefined }));
    if (!lines.length) return;
    setBusy(true); setError(null);
    try { await api(`/v1/production/work-orders/${wo.id}/issues`, { method: 'POST', json: { version: wo.version, lines } }); onDone(); } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <form className="space-y-2 border-t border-line p-4" onSubmit={submit}>
      <h3 className="text-[13px] font-semibold">Issue material from {wo.locationName}</h3>
      <ErrorNote error={error} />
      {wo.materials.map((m, i) => (
        <div key={m.productId} className="grid items-end gap-2 sm:grid-cols-[1.5fr_1fr_1fr]">
          <p className="text-[13px]">{m.sku}<span className="block text-xs text-muted">{fmtQuantity(m.shortQty)} {m.unit} still needed</span></p>
          <Field label="Quantity" htmlFor={`iss-q-${i}`}><Input id={`iss-q-${i}`} inputMode="decimal" value={rows[i]!.quantity}
            onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} /></Field>
          <Field label="Batch / lot" htmlFor={`iss-b-${i}`}><Input id={`iss-b-${i}`} maxLength={60} value={rows[i]!.batch}
            onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, batch: e.target.value } : x)))} /></Field>
        </div>
      ))}
      <Button type="submit" variant="primary" busy={busy}>Issue material</Button>
    </form>
  );
}

function ReportForm({ wo, onDone }: { wo: WorkOrderView; onDone: () => void }) {
  const [f, setF] = useState({ producedQty: '', scrapQty: '', scrapReason: '', batch: '', complete: false });
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api(`/v1/production/work-orders/${wo.id}/reports`, { method: 'POST', json: {
        version: wo.version, producedQty: f.producedQty || '0', scrapQty: f.scrapQty || '0', scrapReason: f.scrapReason || undefined, batch: f.batch || undefined, complete: f.complete,
      } });
      onDone();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <form className="mt-4 space-y-2 border-t border-line pt-3" onSubmit={submit}>
      <h3 className="text-[13px] font-semibold">Report output</h3>
      <ErrorNote error={error} />
      <div className="grid gap-2 sm:grid-cols-4">
        <Field label={`Good (${wo.unit})`} htmlFor="rep-good"><Input id="rep-good" inputMode="decimal" value={f.producedQty} onChange={(e) => setF({ ...f, producedQty: e.target.value })} /></Field>
        <Field label="Scrap" htmlFor="rep-scrap"><Input id="rep-scrap" inputMode="decimal" value={f.scrapQty} onChange={(e) => setF({ ...f, scrapQty: e.target.value })} /></Field>
        <Field label="Scrap reason" htmlFor="rep-reason"><Input id="rep-reason" maxLength={240} value={f.scrapReason} onChange={(e) => setF({ ...f, scrapReason: e.target.value })} /></Field>
        <Field label="Batch / lot" htmlFor="rep-batch"><Input id="rep-batch" maxLength={60} value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="accent-accent-600" checked={f.complete} onChange={(e) => setF({ ...f, complete: e.target.checked })} /> This completes the work order</label>
      <Button type="submit" variant="primary" busy={busy}>Record output</Button>
    </form>
  );
}
