'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { CreateEnquirySchema, type CreateEnquiry, type Enquiry } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Button, Card, Empty, ErrorNote, Field, Input, PageHeader, Spinner, Textarea, cx } from '@/components/ui';
import { api, qs, type ListResponse } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

const endpoint = '/v1/sales/enquiries';
const emptyLine = { productId: '', quantity: '' };

function EnquiryForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { control, register, handleSubmit, formState: { errors, isSubmitting } } = useForm<CreateEnquiry>({
    resolver: zodResolver(CreateEnquirySchema),
    defaultValues: { title: '', buyerId: '', notes: '', lines: [emptyLine] },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const [units, setUnits] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const save = handleSubmit(async (values) => {
    setError(null);
    try {
      await api(endpoint, { method: 'POST', json: values });
      onSaved();
    } catch (e) {
      setError(e);
    }
  });

  return (
    <Card className="max-w-4xl" title="New enquiry">
      <form onSubmit={save} className="space-y-4" noValidate>
        <ErrorNote error={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Enquiry title" htmlFor="enquiry-title" error={errors.title?.message} required>
            <Input id="enquiry-title" maxLength={160} aria-invalid={!!errors.title} {...register('title')} />
          </Field>
          <Field label="Buyer" htmlFor="enquiry-buyer" error={errors.buyerId?.message} required>
            <Controller control={control} name="buyerId" render={({ field }) => (
              <RefPicker id="enquiry-buyer" refKind="buyer" value={field.value || null} invalid={!!errors.buyerId}
                onChange={(id) => field.onChange(id ?? '')} />
            )} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[13px] font-semibold">Requested products</legend>
          {fields.map(({ id }, index) => {
            const lineErrors = errors.lines?.[index];
            return (
              <div key={id} className="grid items-start gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
                <Field label={`Product ${index + 1}`} htmlFor={`enquiry-product-${index}`} error={lineErrors?.productId?.message} required>
                  <Controller control={control} name={`lines.${index}.productId`} render={({ field }) => (
                    <RefPicker id={`enquiry-product-${index}`} refKind="product" value={field.value || null}
                      invalid={!!lineErrors?.productId} onChange={(productId, _, row) => {
                        field.onChange(productId ?? '');
                        setUnits((current) => ({ ...current, [id]: row?._refs?.base_uom_id ?? '' }));
                      }} />
                  )} />
                </Field>
                <Field label={units[id] ? `Quantity (${units[id]})` : 'Quantity'} htmlFor={`enquiry-quantity-${index}`} error={lineErrors?.quantity?.message} required>
                  <Input id={`enquiry-quantity-${index}`} inputMode="decimal" aria-invalid={!!lineErrors?.quantity} {...register(`lines.${index}.quantity`)} />
                </Field>
                {fields.length > 1 && <Button type="button" variant="ghost" className="sm:mt-5" aria-label={`Remove product ${index + 1}`} onClick={() => remove(index)}>Remove</Button>}
              </div>
            );
          })}
          <Button type="button" variant="ghost" size="sm" disabled={fields.length >= 20} onClick={() => append(emptyLine)}><Plus className="size-3.5" aria-hidden /> Add product</Button>
        </fieldset>
        <Field label="Buyer notes" htmlFor="enquiry-notes" error={errors.notes?.message}>
          <Textarea id="enquiry-notes" maxLength={2000} aria-invalid={!!errors.notes} {...register('notes')} />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" busy={isSubmitting}>Save enquiry</Button>
          <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

type DotState = 'done' | 'current' | 'attention' | 'pending';
const DOT: Record<DotState, string> = {
  done: 'bg-accent-700 border-accent-700', current: 'bg-white border-accent-700', attention: 'bg-warn border-warn', pending: 'bg-white border-line',
};

/** Mini trade-chain rail for a list row: quotation, pro forma, order, packing, documents, plus the next step in words. */
function Progress({ enquiry: e }: { enquiry: Enquiry }) {
  const accepted = e.quoteStatus === 'accepted';
  const steps: [string, DotState, string][] = [
    ['Quotation', accepted ? 'done' : 'current', !e.quoteStatus ? 'Price the quotation' : `Quotation ${e.quoteStatus}`],
    ['Pro forma', e.hasProforma ? 'done' : accepted ? 'current' : 'pending', 'Create the pro forma'],
    ['Order', e.orderNumber ? 'done' : e.hasProforma ? 'current' : 'pending', 'Confirm the order'],
    ['Packing', e.packed ? 'done' : e.orderNumber ? 'current' : 'pending', 'Record packing'],
    ['Documents', e.documents === 'current' ? 'done' : e.documents === 'stale' ? 'attention' : e.packed ? 'current' : 'pending',
      e.documents === 'stale' ? 'Documents out of date' : 'Issue documents'],
  ];
  const next = steps.find(([, state]) => state !== 'done');
  return (
    <div>
      <span className="flex items-center gap-1" aria-hidden>
        {steps.map(([label, state]) => <span key={label} title={label} className={cx('size-2.5 rounded-full border-2', DOT[state])} />)}
      </span>
      <span className={cx('mt-1 block text-xs', next?.[1] === 'attention' ? 'font-medium text-warn' : 'text-muted')}>
        {next ? next[2] : 'Documents issued'}{e.orderNumber ? <span className="ref"> · {e.orderNumber}</span> : e.quoteNumber ? <span className="ref"> · {e.quoteNumber}</span> : null}
      </span>
    </div>
  );
}

export default function EnquiriesPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data, isPending, error } = useQuery({
    queryKey: ['enquiries', me?.tenant?.id, search, page],
    queryFn: () => api<ListResponse<Enquiry>>(`${endpoint}${qs({ q: search, page })}`),
    enabled: !!me?.tenant,
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Enquiries" actions={me?.permissions.includes('buyers.write') && !showForm && (
        <Button type="button" variant="primary" onClick={() => setShowForm(true)}><Plus className="size-4" aria-hidden /> New enquiry</Button>
      )}>
        <p className="mt-0.5 text-[13px] text-muted">Every buyer request and how far it has moved from quote to issued documents.</p>
      </PageHeader>
      {showForm && <EnquiryForm onCancel={() => setShowForm(false)} onSaved={() => {
        setShowForm(false);
        setSearch('');
        setPage(1);
        void queryClient.invalidateQueries({ queryKey: ['enquiries'] });
      }} />}
      <section className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="border-b border-line p-3">
          <Input className="max-w-xs" aria-label="Search enquiries" placeholder="Search enquiry or buyer" maxLength={160} value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
        </div>
        {isPending && <Spinner />}
        <ErrorNote error={error} />
        {data?.rows.length === 0 && <Empty title={search ? 'No matching enquiries' : 'No enquiries yet'}>
          {!search && <>Record a buyer request with New enquiry. You need a <Link className="font-medium text-accent-700 hover:underline" href="/masters/buyer/new">buyer</Link> and a <Link className="font-medium text-accent-700 hover:underline" href="/masters/product/new">product</Link> first.</>}
        </Empty>}
        {!!data?.rows.length && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="bg-paper text-xs text-muted">
                <tr><th scope="col" className="px-4 py-2">Enquiry</th><th scope="col" className="px-4 py-2">Progress</th><th scope="col" className="px-4 py-2">Buyer</th><th scope="col" className="px-4 py-2">Received</th><th scope="col" className="sr-only">Workflow</th></tr>
              </thead>
              <tbody>
                {data.rows.map((enquiry) => (
                  <tr key={enquiry.id} className="border-t border-line align-top">
                    <td className="min-w-52 px-4 py-2.5">
                      <details>
                        <summary className="cursor-pointer font-medium text-ink">{enquiry.title}</summary>
                        <ul className="mt-2 space-y-1 pl-4 text-muted">
                          {enquiry.lines.map((line) => <li key={line.id}>{line.productName} · {fmtQuantity(line.quantity)} {line.unit}</li>)}
                        </ul>
                        {enquiry.notes && <p className="mt-2 whitespace-pre-wrap pl-4">{enquiry.notes}</p>}
                      </details>
                    </td>
                    <td className="min-w-48 px-4 py-2.5"><Progress enquiry={enquiry} /></td>
                    <td className="min-w-42 px-4 py-2.5"><Link className="text-accent-700 hover:underline" href={`/masters/buyer/${enquiry.buyerId}`}>{enquiry.buyerName}</Link></td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted">{fmtDate(enquiry.createdAt)}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right"><Link className="font-medium text-accent-700 hover:underline" href={`/sales/enquiries/${enquiry.id}`}>Open workflow</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-end gap-2 border-t border-line p-3 text-xs text-muted">
            Page {data.page} of {Math.ceil(data.total / data.pageSize)}
            <Button type="button" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <Button type="button" size="sm" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
          </div>
        )}
      </section>
    </div>
  );
}
