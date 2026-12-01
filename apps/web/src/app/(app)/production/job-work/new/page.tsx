'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SaveJobWorkSchema, type SaveJobWork } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Button, Card, ErrorNote, Field, Input, PageHeader, Select } from '@/components/ui';
import { api } from '@/lib/api';

export default function NewJobWorkPage() {
  const router = useRouter();
  const [form, setForm] = useState<SaveJobWork>({
    entityId: '', partyId: '', process: '', inputProductId: '', outputProductId: '', locationId: '', goodsKind: 'input', yieldPct: '100', allowedWastagePct: '0', ratePerUnit: '0', note: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const set = (key: keyof SaveJobWork) => (value: string | null) => setForm((f) => ({ ...f, [key]: value ?? '' }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = SaveJobWorkSchema.safeParse(form);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({}); setError(null); setBusy(true);
    try {
      const { id } = await api<{ id: string }>('/v1/production/job-work', { method: 'POST', json: parsed.data });
      router.push(`/production/job-work/${id}`);
    } catch (err) { setError(err); setBusy(false); }
  };
  const text = (key: keyof SaveJobWork, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, required = false) => (
    <Field label={label} htmlFor={`jw-${key}`} error={errors[key]} required={required}>
      <Input id={`jw-${key}`} value={String(form[key] ?? '')} onChange={(e) => set(key)(e.target.value)} {...extra} />
    </Field>
  );
  const ref = (key: keyof SaveJobWork, label: string, refKind: string) => (
    <Field label={label} htmlFor={`jw-${key}`} error={errors[key]} required>
      <RefPicker id={`jw-${key}`} refKind={refKind} value={(form[key] as string) || null} onChange={set(key)} invalid={!!errors[key]} />
    </Field>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader eyebrow={<Link href="/production/job-work" className="hover:underline">Job work</Link>} title="New job-work order">
        <p className="mt-0.5 text-[13px] text-muted">Material goes out on challans against this order; the agreed yield and wastage drive the reconciliation.</p>
      </PageHeader>
      <Card>
        <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={save}>
          <ErrorNote error={error} />
          {ref('partyId', 'Job worker', 'party')}
          {text('process', 'Process', { placeholder: 'Polishing, cutting, printing' }, true)}
          {ref('inputProductId', 'Material sent', 'product')}
          {ref('outputProductId', 'Product returned', 'product')}
          {ref('locationId', 'Sent from / returned to', 'location')}
          {ref('entityId', 'Company', 'legal_entity')}
          <Field label="Goods sent are" htmlFor="jw-kind">
            <Select id="jw-kind" value={form.goodsKind} onChange={(e) => set('goodsKind')(e.target.value)}>
              <option value="input">Inputs (return within 1 year)</option><option value="capital_goods">Capital goods (return within 3 years)</option>
            </Select>
          </Field>
          {text('yieldPct', 'Agreed yield %', { inputMode: 'decimal' }, true)}
          {text('allowedWastagePct', 'Allowed wastage %', { inputMode: 'decimal' })}
          {text('ratePerUnit', 'Job-work rate per unit returned', { inputMode: 'decimal' })}
          <div className="sm:col-span-2">{text('note', 'Note', { maxLength: 500 })}</div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={busy}>Create job-work order</Button>
            <Link href="/production/job-work" className="inline-flex h-8 items-center px-3 text-[13px] text-muted hover:text-ink">Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
