'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { CreateSampleSchema, SAMPLE_LABELS, type AdvanceSample, type CreateSample, type Sample, type TradeWorkspace } from '@jahaaz/shared';
import { Badge, Button, Card, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate, fmtQuantity } from '@/lib/format';

type Lines = TradeWorkspace['enquiry']['lines'];

/** Samples sent against this enquiry, each moved one step at a time to buyer feedback. */
export function Samples({ enquiryId, lines, canWrite }: { enquiryId: string; lines: Lines; canWrite: boolean }) {
  const path = `/v1/sales/enquiries/${enquiryId}/samples`;
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: [path], queryFn: () => api<Sample[]>(path) });
  const [adding, setAdding] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [path] });
  const advance = useMutation({
    mutationFn: ({ id, ...step }: AdvanceSample & { id: string }) => api(`${path}/${id}`, { method: 'PATCH', json: step }),
    onSuccess: refresh,
  });

  return (
    <Card title="Samples" actions={canWrite && !adding && <Button type="button" size="sm" onClick={() => setAdding(true)}>Request sample</Button>}>
      <div className="space-y-3">
        <ErrorNote error={list.error ?? advance.error} />
        {adding && <SampleForm path={path} lines={lines} onDone={() => { setAdding(false); void refresh(); }} onCancel={() => setAdding(false)} />}
        {list.isPending ? <Spinner label="Loading samples" /> : list.data?.length === 0 && !adding
          ? <p className="text-[13px] text-muted">No samples for this enquiry.</p>
          : (
            <ul className="divide-y divide-line rounded-md border border-line empty:hidden">
              {list.data?.map((s) => (
                <li key={s.id} className="space-y-1.5 px-3 py-2.5 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{fmtQuantity(s.quantity)} {s.unit} {s.sku} · {s.purpose}</span>
                    <Badge tone={s.status === 'feedback' ? (s.approved ? 'ok' : 'warn') : 'teal'}>
                      {SAMPLE_LABELS[s.status]}{s.status === 'feedback' ? (s.approved ? ': approved' : ': not approved') : ''}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted">
                    Requested {fmtDate(s.createdAt)}{s.costInr ? ` · cost INR ${fmtAmount(s.costInr)}` : ''}
                    {s.courier && ` · ${s.courier} AWB ${s.awb} on ${fmtDate(s.dispatchedOn)}`}
                    {s.deliveredOn && ` · delivered ${fmtDate(s.deliveredOn)}`}
                  </p>
                  {s.feedback && <p>&ldquo;{s.feedback}&rdquo;</p>}
                  {canWrite && <NextStep sample={s} busy={advance.isPending} onAdvance={(step) => advance.mutate({ id: s.id, ...step })} />}
                </li>
              ))}
            </ul>
          )}
      </div>
    </Card>
  );
}

function NextStep({ sample, busy, onAdvance }: { sample: Sample; busy: boolean; onAdvance: (step: AdvanceSample) => void }) {
  const [courier, setCourier] = useState('');
  const [awb, setAwb] = useState('');
  const [feedback, setFeedback] = useState('');
  const version = sample.version;
  const id = (name: string) => `sample-${sample.id}-${name}`;
  switch (sample.status) {
    case 'requested':
      return <Button type="button" size="sm" busy={busy} onClick={() => onAdvance({ to: 'in_production', version })}>Start production</Button>;
    case 'in_production':
      return (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); onAdvance({ to: 'dispatched', version, courier, awb }); }}>
          <Field label="Courier" htmlFor={id('courier')}><Input id={id('courier')} value={courier} maxLength={80} onChange={(e) => setCourier(e.target.value)} /></Field>
          <Field label="AWB number" htmlFor={id('awb')}><Input id={id('awb')} value={awb} maxLength={60} onChange={(e) => setAwb(e.target.value)} /></Field>
          <Button type="submit" size="sm" busy={busy}>Mark dispatched</Button>
        </form>
      );
    case 'dispatched':
      return <Button type="button" size="sm" busy={busy} onClick={() => onAdvance({ to: 'delivered', version })}>Mark delivered</Button>;
    case 'delivered':
      return (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Buyer feedback" htmlFor={id('feedback')} className="min-w-64 flex-1">
            <Input id={id('feedback')} value={feedback} maxLength={1000} onChange={(e) => setFeedback(e.target.value)} />
          </Field>
          <Button type="button" size="sm" busy={busy} onClick={() => onAdvance({ to: 'feedback', version, feedback, approved: true })}>Approved</Button>
          <Button type="button" size="sm" busy={busy} onClick={() => onAdvance({ to: 'feedback', version, feedback, approved: false })}>Not approved</Button>
        </div>
      );
    default:
      return null;
  }
}

function SampleForm({ path, lines, onDone, onCancel }: { path: string; lines: Lines; onDone: () => void; onCancel: () => void }) {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<CreateSample>({
    resolver: zodResolver(CreateSampleSchema),
    defaultValues: { productId: lines[0]?.productId ?? '', quantity: '1', purpose: '', costInr: '' },
  });
  const [error, setError] = useState<unknown>();
  const save = handleSubmit(async (values) => {
    setError(null);
    try { await api(path, { method: 'POST', json: values }); onDone(); } catch (e) { setError(e); }
  });
  const a11y = (name: keyof CreateSample) => ({ id: `sample-${name}`, 'aria-invalid': !!errors[name], 'aria-describedby': errors[name] ? `sample-${name}-err` : undefined });
  return (
    <form className="space-y-3 rounded-md border border-line p-3" noValidate onSubmit={save}>
      <ErrorNote error={error} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Product" htmlFor="sample-productId" error={errors.productId?.message} required>
          <Select {...a11y('productId')} {...register('productId')}>
            {lines.map((line) => <option key={line.lineId} value={line.productId}>{line.sku}</option>)}
          </Select>
        </Field>
        <Field label="Sample quantity" htmlFor="sample-quantity" error={errors.quantity?.message} required>
          <Input inputMode="decimal" {...a11y('quantity')} {...register('quantity')} />
        </Field>
        <Field label="Purpose" htmlFor="sample-purpose" error={errors.purpose?.message} required>
          <Input maxLength={240} {...a11y('purpose')} {...register('purpose')} />
        </Field>
        <Field label="Cost (INR)" htmlFor="sample-costInr" error={errors.costInr?.message}>
          <Input inputMode="decimal" {...a11y('costInr')} {...register('costInr')} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={isSubmitting}>Save sample</Button>
        <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
