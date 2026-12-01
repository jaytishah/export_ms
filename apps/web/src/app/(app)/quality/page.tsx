'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { INSPECTION_STAGE_LABELS, QcHoldSchema, QcInspectionSchema, type InspectionStage, type QcHoldRow, type QcInspectionRow } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

const holdTone = { active: 'warn', released: 'ok', rejected: 'neutral' } as const;
const issuesOf = (error: { issues: { path: PropertyKey[]; message: string }[] }) => Object.fromEntries(error.issues.map((i) => [String(i.path[0]), i.message]));

export default function QualityPage() {
  const { data: me } = useMe();
  const canWrite = !!me?.permissions.includes('production.write');
  const holds = useQuery({ queryKey: ['/v1/quality/holds'], queryFn: () => api<QcHoldRow[]>('/v1/quality/holds') });
  const inspections = useQuery({ queryKey: ['/v1/quality/inspections'], queryFn: () => api<QcInspectionRow[]>('/v1/quality/inspections') });
  const active = holds.data?.filter((h) => h.status === 'active') ?? [];
  const failed = inspections.data?.filter((i) => i.result === 'fail').length ?? 0;

  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader title="Quality">
        <p className="mt-0.5 text-[13px] text-muted">Inspect lots against an accept/reject plan. A failed lot goes on hold and cannot be issued, moved, reserved or shipped until QC releases it.</p>
      </PageHeader>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Lots on hold" value={active.length} tone={active.length ? 'text-warn' : ''} />
        <Stat label="Inspections recorded" value={inspections.data?.length ?? 0} />
        <Stat label="Failed inspections" value={failed} tone={failed ? 'text-warn' : ''} />
      </div>

      {canWrite && <div className="grid gap-4 lg:grid-cols-2"><InspectionForm /><HoldForm /></div>}

      <Card title="QC holds">
        {holds.isPending ? <Spinner /> : <ErrorNote error={holds.error} />}
        {holds.data && (holds.data.length === 0 ? <p className="text-[13px] text-muted">No holds. Every lot is free to move.</p> : (
          <ul className="divide-y divide-line">{holds.data.map((h) => <HoldItem key={h.id} hold={h} canWrite={canWrite} />)}</ul>
        ))}
      </Card>

      <Card title="Inspections">
        {inspections.isPending ? <Spinner /> : <ErrorNote error={inspections.error} />}
        {inspections.data && (inspections.data.length === 0 ? <p className="text-[13px] text-muted">No inspections recorded yet.</p> : (
          <table className="w-full text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted"><tr>
              <th scope="col" className="px-3 py-2">Lot</th><th scope="col" className="px-3 py-2">Stage</th>
              <th scope="col" className="px-3 py-2 text-right">Lot / sample</th><th scope="col" className="px-3 py-2 text-right">Ac</th>
              <th scope="col" className="px-3 py-2 text-right">Crit / maj / min</th><th scope="col" className="px-3 py-2">Result</th><th scope="col" className="px-3 py-2">On</th></tr></thead>
            <tbody className="divide-y divide-line">
              {inspections.data.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2">{i.description}<span className="block text-xs text-muted">{i.sku}{i.batch && ` · ${i.batch}`} · {i.locationName}{i.workOrderNumber && ` · ${i.workOrderNumber}`}</span></td>
                  <td className="px-3 py-2">{INSPECTION_STAGE_LABELS[i.stage]}</td>
                  <td className="tnum px-3 py-2 text-right">{i.lotSize} / {i.sampleSize}</td>
                  <td className="tnum px-3 py-2 text-right">{i.acceptNo}</td>
                  <td className="tnum px-3 py-2 text-right">{i.critical} / {i.major} / {i.minor}</td>
                  <td className="px-3 py-2"><Badge tone={i.result === 'pass' ? 'ok' : 'warn'}>{i.result === 'pass' ? 'Pass' : 'Fail'}</Badge>
                    {i.reasons.length > 0 && <span className="block text-xs text-muted">{i.reasons.join('; ')}</span>}</td>
                  <td className="px-3 py-2">{fmtDate(i.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </Card>
    </div>
  );
}

function Stat({ label, value, tone = '' }: { label: string; value: number; tone?: string }) {
  return <Card><p className="text-xs text-muted">{label}</p><p className={`tnum mt-1 text-2xl font-semibold ${tone}`}>{value}</p></Card>;
}

function HoldItem({ hold: h, canWrite }: { hold: QcHoldRow; canWrite: boolean }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn: (decision: 'release' | 'reject') => api(`/v1/quality/holds/${h.id}/decision`, { method: 'POST', json: { version: h.version, decision, note } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['/v1/quality/holds'] }),
  });
  return (
    <li className="py-3 text-[13px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{h.description} <span className="font-normal text-muted">{h.sku}{h.batch ? ` · batch ${h.batch}` : ' · all batches'} · {h.locationName}</span></p>
          <p className="text-muted">{h.reason}</p>
          {h.decisionNote && <p className="mt-0.5"><span className="text-muted">Decision </span>{h.decisionNote}{h.decidedAt && ` · ${fmtDate(h.decidedAt)}`}</p>}
        </div>
        <div className="text-right">
          <Badge tone={holdTone[h.status]}>{h.status === 'active' ? 'On hold' : h.status === 'released' ? 'Released' : 'Rejected'}</Badge>
          <p className="tnum mt-1">{fmtQuantity(h.heldQty)} {h.unit}</p>
        </div>
      </div>
      {canWrite && h.status === 'active' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input aria-label="Decision basis" placeholder="Decision basis: test report, CAPA reference" className="min-w-64 flex-1" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button busy={decide.isPending} disabled={note.trim().length < 3} onClick={() => decide.mutate('release')}>Release</Button>
          <Button busy={decide.isPending} disabled={note.trim().length < 3} onClick={() => decide.mutate('reject')}>Reject and write off</Button>
        </div>
      )}
      <ErrorNote error={decide.error} />
    </li>
  );
}

const blankInspection = { stage: 'incoming' as InspectionStage, productId: '', locationId: '', batch: '', lotSize: '', sampleSize: '', acceptNo: '', critical: '0', major: '0', minor: '0', note: '' };

function InspectionForm() {
  const qc = useQueryClient();
  const [form, setForm] = useState(blankInspection);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (v: string | null) => setForm((f) => ({ ...f, [k]: v ?? '' }));
  const save = useMutation({
    mutationFn: (json: unknown) => api<{ result: 'pass' | 'fail'; reasons: string[] }>('/v1/quality/inspections', { method: 'POST', json }),
    onSuccess: () => { setForm(blankInspection); void qc.invalidateQueries({ queryKey: ['/v1/quality/inspections'] }); void qc.invalidateQueries({ queryKey: ['/v1/quality/holds'] }); },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = QcInspectionSchema.safeParse({ ...form, batch: form.batch || undefined, note: form.note || undefined });
    if (!parsed.success) { setErrors(issuesOf(parsed.error)); return; }
    setErrors({}); save.mutate(parsed.data);
  };
  return (
    <Card title="Record an inspection">
      <form className="grid gap-3 sm:grid-cols-3" noValidate onSubmit={submit}>
        <Field className="sm:col-span-2" label="Product" htmlFor="qi-product" error={errors.productId} required>
          <RefPicker id="qi-product" refKind="product" value={form.productId || null} onChange={set('productId')} invalid={!!errors.productId} /></Field>
        <Field label="Stage" htmlFor="qi-stage">
          <Select id="qi-stage" value={form.stage} onChange={(e) => set('stage')(e.target.value)}>
            {Object.entries(INSPECTION_STAGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field className="sm:col-span-2" label="Location" htmlFor="qi-loc" error={errors.locationId} required>
          <RefPicker id="qi-loc" refKind="location" value={form.locationId || null} onChange={set('locationId')} invalid={!!errors.locationId} /></Field>
        <Field label="Batch" htmlFor="qi-batch"><Input id="qi-batch" value={form.batch} onChange={(e) => set('batch')(e.target.value)} /></Field>
        <Field label="Lot size" htmlFor="qi-lot" error={errors.lotSize} required><Input id="qi-lot" inputMode="numeric" value={form.lotSize} onChange={(e) => set('lotSize')(e.target.value)} /></Field>
        <Field label="Sample size" htmlFor="qi-sample" error={errors.sampleSize} required><Input id="qi-sample" inputMode="numeric" value={form.sampleSize} onChange={(e) => set('sampleSize')(e.target.value)} /></Field>
        <Field label="Accept no. (Ac)" htmlFor="qi-ac" error={errors.acceptNo} required><Input id="qi-ac" inputMode="numeric" value={form.acceptNo} onChange={(e) => set('acceptNo')(e.target.value)} /></Field>
        <Field label="Critical defects" htmlFor="qi-crit"><Input id="qi-crit" inputMode="numeric" value={form.critical} onChange={(e) => set('critical')(e.target.value)} /></Field>
        <Field label="Major defects" htmlFor="qi-maj"><Input id="qi-maj" inputMode="numeric" value={form.major} onChange={(e) => set('major')(e.target.value)} /></Field>
        <Field label="Minor defects" htmlFor="qi-min"><Input id="qi-min" inputMode="numeric" value={form.minor} onChange={(e) => set('minor')(e.target.value)} /></Field>
        <div className="flex items-center gap-3 sm:col-span-3">
          <Button type="submit" variant="primary" busy={save.isPending}>Record verdict</Button>
          {save.data && <Badge tone={save.data.result === 'pass' ? 'ok' : 'warn'}>{save.data.result === 'pass' ? 'Passed' : `Failed, lot put on hold: ${save.data.reasons.join('; ')}`}</Badge>}
        </div>
        <ErrorNote error={save.error} />
      </form>
    </Card>
  );
}

function HoldForm() {
  const qc = useQueryClient();
  const blank = { productId: '', locationId: '', batch: '', reason: '' };
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (v: string | null) => setForm((f) => ({ ...f, [k]: v ?? '' }));
  const save = useMutation({
    mutationFn: (json: unknown) => api('/v1/quality/holds', { method: 'POST', json }),
    onSuccess: () => { setForm(blank); void qc.invalidateQueries({ queryKey: ['/v1/quality/holds'] }); },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = QcHoldSchema.safeParse({ ...form, batch: form.batch || undefined });
    if (!parsed.success) { setErrors(issuesOf(parsed.error)); return; }
    setErrors({}); save.mutate(parsed.data);
  };
  return (
    <Card title="Put stock on hold">
      <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={submit}>
        <Field className="sm:col-span-2" label="Product" htmlFor="qh-product" error={errors.productId} required>
          <RefPicker id="qh-product" refKind="product" value={form.productId || null} onChange={set('productId')} invalid={!!errors.productId} /></Field>
        <Field label="Location" htmlFor="qh-loc" error={errors.locationId} required>
          <RefPicker id="qh-loc" refKind="location" value={form.locationId || null} onChange={set('locationId')} invalid={!!errors.locationId} /></Field>
        <Field label="Batch (blank holds every batch)" htmlFor="qh-batch"><Input id="qh-batch" value={form.batch} onChange={(e) => set('batch')(e.target.value)} /></Field>
        <Field className="sm:col-span-2" label="Reason" htmlFor="qh-reason" error={errors.reason} required>
          <Input id="qh-reason" value={form.reason} onChange={(e) => set('reason')(e.target.value)} placeholder="Buyer complaint, shade variation, pending lab test" /></Field>
        <div className="sm:col-span-2"><Button type="submit" busy={save.isPending}>Place hold</Button></div>
        <ErrorNote error={save.error} />
      </form>
    </Card>
  );
}
