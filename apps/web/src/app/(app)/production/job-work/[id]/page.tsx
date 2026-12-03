'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { JobWorkView } from '@jahaaz/shared';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

const KIND = { sent: 'Sent', processed: 'Processed return', unprocessed: 'Unprocessed return', wastage: 'Wastage' } as const;
const today = () => new Date().toISOString().slice(0, 10);

export default function JobWorkPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/v1/production/job-work/${id}`;
  const qc = useQueryClient();
  const { data: me } = useMe();
  const canWrite = !!me?.permissions.includes('production.write');
  const jw = useQuery({ queryKey: [path], queryFn: () => api<JobWorkView>(path) });
  const refresh = () => qc.invalidateQueries({ queryKey: [path] });
  const close = useMutation({ mutationFn: (version: number) => api(`${path}/close`, { method: 'POST', json: { version } }), onSuccess: refresh });
  if (jw.isPending) return <Spinner />;
  if (!jw.data) return <ErrorNote error={jw.error} />;
  const j = jw.data;
  const r = j.reconciliation;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/production/job-work" className="hover:underline">Job work</Link>} title={`${j.number} · ${j.process}`}
        actions={<>{j.overdue && <Badge tone="warn">Return overdue</Badge>}<Badge tone={j.status === 'open' ? 'accent' : 'ok'}>{j.status === 'open' ? 'Open' : 'Closed'}</Badge></>}>
        <p className="mt-0.5 text-[13px] text-muted">{j.partyName} · {j.inputSku} {j.inputName} → {j.outputSku} {j.outputName} · {j.locationName}</p>
      </PageHeader>
      <ErrorNote error={close.error} />

      <div className="grid gap-3 sm:grid-cols-4">
        <Card><DocField label="Sent" value={`${fmtQuantity(j.totals.sent)} ${j.unit}`} /></Card>
        <Card><DocField label="With job worker" value={<span className={Number(r.withJobWorker) > 0 ? 'text-warn' : ''}>{fmtQuantity(r.withJobWorker)} {j.unit}</span>} /></Card>
        <Card><DocField label="Excess wastage" value={<span className={Number(r.excessWastage) > 0 ? 'text-warn' : ''}>{fmtQuantity(r.excessWastage)} {j.unit}</span>} /></Card>
        <Card><DocField label="Payable to job worker" value={`₹ ${Number(j.amountPayable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`} /></Card>
      </div>

      <Card title="Material reconciliation (ITC-04 working)">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-[13px]">
          <DocField label="Processed returned" value={`${fmtQuantity(j.totals.processedReturned)} ${j.unit}`} />
          <DocField label={`Input consumed at ${j.yieldPct}% yield`} value={`${fmtQuantity(r.inputConsumed)} ${j.unit}`} />
          <DocField label="Unprocessed returned" value={`${fmtQuantity(j.totals.unprocessedReturned)} ${j.unit}`} />
          <DocField label={`Wastage (allowed ${j.allowedWastagePct}%)`} value={`${fmtQuantity(j.totals.wastage)} ${j.unit}`} />
        </div>
        {canWrite && j.status === 'open' && (
          <div className="mt-3 border-t border-line pt-3">
            <Button busy={close.isPending} disabled={Number(r.withJobWorker) > 0} onClick={() => close.mutate(j.version)}>Close order</Button>
            {Number(r.withJobWorker) > 0 && <span className="ml-2 text-xs text-muted">Can close once nothing is left with the job worker.</span>}
          </div>
        )}
      </Card>

      {canWrite && j.status === 'open' && <div className="grid gap-4 lg:grid-cols-2"><SendForm j={j} onDone={refresh} /><ReceiveForm j={j} onDone={refresh} /></div>}

      <Card title="Challans and returns" flush>
        {j.movements.length === 0 ? <p className="p-4 text-[13px] text-muted">Nothing sent yet.</p> : (
          <table className="w-full text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted"><tr>
              <th scope="col" className="px-3 py-2">On</th><th scope="col" className="px-3 py-2">Movement</th><th scope="col" className="px-3 py-2">Challan</th>
              <th scope="col" className="px-3 py-2">Batch</th><th scope="col" className="px-3 py-2 text-right">Quantity</th><th scope="col" className="px-3 py-2">Return by</th></tr></thead>
            <tbody className="divide-y divide-line">
              {j.movements.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2">{fmtDate(m.on)}</td>
                  <td className="px-3 py-2">{KIND[m.kind]}</td>
                  <td className="ref px-3 py-2">{m.challan ?? '—'}</td>
                  <td className="px-3 py-2">{m.batch ?? '—'}</td>
                  <td className="tnum px-3 py-2 text-right">{m.kind === 'sent' ? '−' : '+'}{fmtQuantity(m.quantity)} {j.unit}</td>
                  <td className="px-3 py-2">{m.dueOn ? <>{fmtDate(m.dueOn)}{m.daysLeft !== null && <Badge tone={m.daysLeft < 0 ? 'warn' : 'neutral'} className="ml-1">{m.daysLeft < 0 ? `${-m.daysLeft} days overdue` : `${m.daysLeft} days left`}</Badge>}</> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function SendForm({ j, onDone }: { j: JobWorkView; onDone: () => void }) {
  const [f, setF] = useState({ quantity: '', batch: '', sentOn: today(), vehicle: '' });
  const send = useMutation({
    mutationFn: () => api<{ challan: string }>(`/v1/production/job-work/${j.id}/send`, { method: 'POST', json: { version: j.version, ...f, batch: f.batch || undefined, vehicle: f.vehicle || undefined } }),
    onSuccess: () => { setF({ ...f, quantity: '' }); onDone(); },
  });
  return (
    <Card title="Send on a challan">
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <Field label={`Quantity of ${j.inputSku} (${j.unit})`} htmlFor="s-qty"><Input id="s-qty" inputMode="decimal" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Field label="Batch" htmlFor="s-batch"><Input id="s-batch" value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })} /></Field>
        <Field label="Sent on" htmlFor="s-on"><Input id="s-on" type="date" value={f.sentOn} onChange={(e) => setF({ ...f, sentOn: e.target.value })} /></Field>
        <Field label="Vehicle no." htmlFor="s-veh"><Input id="s-veh" value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} /></Field>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" busy={send.isPending} disabled={!/[1-9]/.test(f.quantity)}>Issue challan</Button>
          {send.data && <Badge tone="ok">Challan {send.data.challan}</Badge>}
        </div>
        <ErrorNote error={send.error} />
      </form>
    </Card>
  );
}

function ReceiveForm({ j, onDone }: { j: JobWorkView; onDone: () => void }) {
  const blank = { processedQty: '', unprocessedQty: '', wastageQty: '', batch: '', receivedOn: today(), partyChallan: '' };
  const [f, setF] = useState(blank);
  const receive = useMutation({
    mutationFn: () => api(`/v1/production/job-work/${j.id}/receive`, {
      method: 'POST',
      json: { version: j.version, processedQty: f.processedQty || '0', unprocessedQty: f.unprocessedQty || '0', wastageQty: f.wastageQty || '0', batch: f.batch || undefined, receivedOn: f.receivedOn, partyChallan: f.partyChallan || undefined },
    }),
    onSuccess: () => { setF(blank); onDone(); },
  });
  return (
    <Card title="Record a return">
      <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); receive.mutate(); }}>
        <Field label={`Processed ${j.outputSku}`} htmlFor="r-p"><Input id="r-p" inputMode="decimal" value={f.processedQty} onChange={(e) => setF({ ...f, processedQty: e.target.value })} /></Field>
        <Field label="Unprocessed back" htmlFor="r-u"><Input id="r-u" inputMode="decimal" value={f.unprocessedQty} onChange={(e) => setF({ ...f, unprocessedQty: e.target.value })} /></Field>
        <Field label="Wastage" htmlFor="r-w"><Input id="r-w" inputMode="decimal" value={f.wastageQty} onChange={(e) => setF({ ...f, wastageQty: e.target.value })} /></Field>
        <Field label="Batch" htmlFor="r-b"><Input id="r-b" value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })} /></Field>
        <Field label="Received on" htmlFor="r-on"><Input id="r-on" type="date" value={f.receivedOn} onChange={(e) => setF({ ...f, receivedOn: e.target.value })} /></Field>
        <Field label="Party challan" htmlFor="r-ch"><Input id="r-ch" value={f.partyChallan} onChange={(e) => setF({ ...f, partyChallan: e.target.value })} /></Field>
        <div className="sm:col-span-3"><Button type="submit" variant="primary" busy={receive.isPending}>Record return</Button></div>
        <ErrorNote error={receive.error} />
      </form>
    </Card>
  );
}
