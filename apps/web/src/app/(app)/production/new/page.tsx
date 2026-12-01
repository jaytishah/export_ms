'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SaveWorkOrderSchema, type SaveWorkOrder } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Button, Card, ErrorNote, Field, Input, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';

export default function NewWorkOrderPage() {
  const router = useRouter();
  const [form, setForm] = useState<SaveWorkOrder>({
    entityId: '', productId: '', locationId: '', plannedQty: '', dueOn: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10), salesOrderId: '', note: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const set = (key: keyof SaveWorkOrder) => (value: string | null) => setForm((f) => ({ ...f, [key]: value ?? '' }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = SaveWorkOrderSchema.safeParse(form);
    if (!parsed.success) { setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message]))); return; }
    setErrors({}); setError(null); setBusy(true);
    try {
      const { id } = await api<{ id: string }>('/v1/production/work-orders', { method: 'POST', json: parsed.data });
      router.push(`/production/${id}`);
    } catch (err) { setError(err); setBusy(false); }
  };

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader eyebrow={<Link href="/production" className="hover:underline">Work orders</Link>} title="New work order">
        <p className="mt-0.5 text-[13px] text-muted">Uses the product&apos;s active bill of materials. Material requirements follow from the planned quantity.</p>
      </PageHeader>
      <Card>
        <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={save}>
          <ErrorNote error={error} />
          <Field className="sm:col-span-2" label="Product to make" htmlFor="wo-product" error={errors.productId} required>
            <RefPicker id="wo-product" refKind="product" value={form.productId || null} onChange={set('productId')} invalid={!!errors.productId} />
          </Field>
          <Field label="Planned quantity (base unit)" htmlFor="wo-qty" error={errors.plannedQty} required>
            <Input id="wo-qty" inputMode="decimal" value={form.plannedQty} onChange={(e) => set('plannedQty')(e.target.value)} />
          </Field>
          <Field label="Due on" htmlFor="wo-due" error={errors.dueOn} required>
            <Input id="wo-due" type="date" value={form.dueOn} onChange={(e) => set('dueOn')(e.target.value)} />
          </Field>
          <Field label="Producing entity" htmlFor="wo-entity" error={errors.entityId} required>
            <RefPicker id="wo-entity" refKind="legal_entity" value={form.entityId || null} onChange={set('entityId')} invalid={!!errors.entityId} />
          </Field>
          <Field label="Plant" htmlFor="wo-plant" error={errors.locationId} required>
            <RefPicker id="wo-plant" refKind="location" value={form.locationId || null} onChange={set('locationId')} invalid={!!errors.locationId} />
          </Field>
          <Field className="sm:col-span-2" label="Note" htmlFor="wo-note">
            <Input id="wo-note" maxLength={500} value={form.note ?? ''} onChange={(e) => set('note')(e.target.value)} />
          </Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={busy}>Create work order</Button>
            <Link href="/production" className="inline-flex h-8 items-center px-3 text-[13px] text-muted hover:text-ink">Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
