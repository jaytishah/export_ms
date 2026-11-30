'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { purchaseTotals, SavePurchaseOrderSchema, type PurchaseLine, type SavePurchaseOrder } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Button, ErrorNote, Field, Input, Select, Spinner, Textarea } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtAmount } from '@/lib/format';

const GST_SLABS = ['0', '0.1', '0.25', '1.5', '3', '5', '12', '18', '28'];
const emptyLine: PurchaseLine = { productId: '', quantity: '', unitPrice: '', gstPct: '18' };

async function rows(kind: string, filters: Record<string, string> = {}) {
  return (await api<ListResponse<Row>>(`/v1/masters/${kind}${qs({ ...filters, pageSize: 500 })}`)).rows;
}

type SalesOrderOption = { id: string; number: string; buyerName: string };
type SalesOrderLine = { productId: string; quantity: string; sku: string; description: string; unit: string };

/** Create or edit a draft purchase order. `initial` carries an existing draft, or a back-to-back start from a sales order. */
export function PurchaseOrderForm({ initial, productLabels = {}, onSave, onCancel }: {
  initial?: Partial<SavePurchaseOrder>; productLabels?: Record<string, string>;
  onSave: (values: SavePurchaseOrder) => Promise<void>; onCancel: () => void;
}) {
  const masters = useQuery({
    queryKey: ['po-masters'],
    queryFn: () => Promise.all([rows('legal_entity'), rows('party'), rows('location')]),
  });
  if (masters.isPending) return <Spinner label="Loading purchase order choices" />;
  if (!masters.data) return <ErrorNote error={masters.error} />;
  const [entities, parties, locations] = masters.data;
  return <Fields entities={entities} suppliers={parties.filter((p) => p.kind === 'supplier' || p.kind === 'job_worker')}
    locations={locations} initial={initial} productLabels={productLabels} onSave={onSave} onCancel={onCancel} />;
}

function Fields({ entities, suppliers, locations, initial, productLabels, onSave, onCancel }: {
  entities: Row[]; suppliers: Row[]; locations: Row[]; initial?: Partial<SavePurchaseOrder>; productLabels: Record<string, string>;
  onSave: (values: SavePurchaseOrder) => Promise<void>; onCancel: () => void;
}) {
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<SavePurchaseOrder>({
    resolver: zodResolver(SavePurchaseOrderSchema),
    defaultValues: {
      expectedVersion: 0, entityId: entities.length === 1 ? entities[0]!.id : '', supplierId: '', salesOrderId: '', deliveryLocationId: '',
      expectedDate: '', terms: '', lines: [emptyLine], ...initial,
    },
  });
  const { fields, append, remove, replace } = useFieldArray({ control, name: 'lines' });
  const [labels, setLabels] = useState(productLabels);
  const [error, setError] = useState<unknown>();
  const entityId = useWatch({ control, name: 'entityId' });
  const salesOrderId = useWatch({ control, name: 'salesOrderId' });
  const lines = useWatch({ control, name: 'lines' }) ?? [];
  const valid = lines.every((l) => /^\d+(\.\d+)?$/.test(l?.quantity ?? '') && /^\d+(\.\d+)?$/.test(l?.unitPrice ?? ''));
  const totals = valid && lines.length ? purchaseTotals(lines as PurchaseLine[]) : null;
  const salesOrders = useQuery({
    queryKey: ['po-sales-orders'],
    queryFn: () => api<SalesOrderOption[]>('/v1/purchasing/sales-orders'),
  });

  const copyLines = async () => {
    if (!salesOrderId) return;
    const source = await api<SalesOrderLine[]>(`/v1/purchasing/sales-orders/${salesOrderId}/lines`);
    replace(source.map((line) => ({ productId: line.productId, quantity: line.quantity, unitPrice: '', gstPct: '18' })));
    setLabels((current) => ({ ...current, ...Object.fromEntries(source.map((line) => [line.productId, `${line.sku} · ${line.description}`])) }));
  };
  const save = handleSubmit(async (values) => {
    setError(null);
    try { await onSave(values); } catch (e) { setError(e); }
  });
  const a11y = (name: string, err?: { message?: string }) => ({ id: `po-${name}`, 'aria-invalid': !!err, 'aria-describedby': err ? `po-${name}-err` : undefined });

  return (
    <form className="space-y-5" noValidate onSubmit={save}>
      <ErrorNote error={error} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Buying entity" htmlFor="po-entityId" error={errors.entityId?.message} required>
          <Select {...a11y('entityId', errors.entityId)} {...register('entityId')} disabled={(initial?.expectedVersion ?? 0) > 0}>
            <option value="">Select entity</option>
            {entities.map((e) => <option key={e.id} value={e.id}>{String(e.legal_name)}</option>)}
          </Select>
        </Field>
        <Field label="Supplier" htmlFor="po-supplierId" error={errors.supplierId?.message} required>
          <Select {...a11y('supplierId', errors.supplierId)} {...register('supplierId')}>
            <option value="">Select supplier</option>
            {suppliers.map((p) => <option key={p.id} value={p.id}>{String(p.legal_name)}</option>)}
          </Select>
        </Field>
        <Field label="Deliver to" htmlFor="po-deliveryLocationId" error={errors.deliveryLocationId?.message} required>
          <Select {...a11y('deliveryLocationId', errors.deliveryLocationId)} {...register('deliveryLocationId')}>
            <option value="">Select location</option>
            {locations.filter((l) => !entityId || l.legal_entity_id === entityId).map((l) => <option key={l.id} value={l.id}>{String(l.name)}</option>)}
          </Select>
        </Field>
        <Field label="Delivery by" htmlFor="po-expectedDate" error={errors.expectedDate?.message} required>
          <Input type="date" {...a11y('expectedDate', errors.expectedDate)} {...register('expectedDate')} />
        </Field>
        <Field label="For export order" htmlFor="po-salesOrderId" error={errors.salesOrderId?.message} help="Optional: buy back-to-back for a sales order">
          <div className="flex gap-2">
            <Select {...a11y('salesOrderId', errors.salesOrderId)} {...register('salesOrderId')}>
              <option value="">None</option>
              {salesOrders.data?.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.buyerName}</option>)}
            </Select>
            {salesOrderId && fields.length <= 1 && !lines[0]?.productId && (
              <Button type="button" size="sm" onClick={() => void copyLines()}>Copy lines</Button>
            )}
          </div>
        </Field>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-[13px] font-semibold">Lines</legend>
        {fields.map((field, index) => {
          const err = errors.lines?.[index];
          return (
            <div key={field.id} className="grid items-start gap-2 rounded-md border border-line p-2.5 md:grid-cols-[minmax(0,2.2fr)_1fr_1fr_0.8fr_auto]">
              <Field label={`Product ${index + 1}`} htmlFor={`po-product-${index}`} error={err?.productId?.message} required>
                <Controller control={control} name={`lines.${index}.productId`} render={({ field: f }) => (
                  <RefPicker id={`po-product-${index}`} refKind="product" value={f.value || null} label={labels[f.value] ?? null}
                    invalid={!!err?.productId} onChange={(productId, title) => { f.onChange(productId ?? ''); if (productId && title) setLabels((c) => ({ ...c, [productId]: title })); }} />
                )} />
              </Field>
              <Field label="Quantity" htmlFor={`po-qty-${index}`} error={err?.quantity?.message} required>
                <Input inputMode="decimal" {...a11y(`qty-${index}`, err?.quantity)} {...register(`lines.${index}.quantity`)} />
              </Field>
              <Field label="Rate (INR)" htmlFor={`po-rate-${index}`} error={err?.unitPrice?.message} required>
                <Input inputMode="decimal" {...a11y(`rate-${index}`, err?.unitPrice)} {...register(`lines.${index}.unitPrice`)} />
              </Field>
              <Field label="GST %" htmlFor={`po-gst-${index}`} error={err?.gstPct?.message} required>
                <Select {...a11y(`gst-${index}`, err?.gstPct)} {...register(`lines.${index}.gstPct`)}>
                  {GST_SLABS.map((slab) => <option key={slab} value={slab}>{slab}%</option>)}
                </Select>
              </Field>
              <div className="flex items-center gap-2 pt-5">
                <span className="tnum text-[13px] text-muted">{totals ? fmtAmount(totals.lines[index]?.total ?? '0') : ''}</span>
                {fields.length > 1 && <button type="button" className="text-xs font-medium text-bad hover:underline" onClick={() => remove(index)} aria-label={`Remove line ${index + 1}`}>Remove</button>}
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" size="sm" onClick={() => append(emptyLine)}>Add line</Button>
          {totals && <p className="tnum text-[13px]" aria-live="polite">Taxable INR {fmtAmount(totals.taxable)} · GST INR {fmtAmount(totals.gst)} · <strong>Total INR {fmtAmount(totals.total)}</strong></p>}
        </div>
      </fieldset>

      <Field label="Terms" htmlFor="po-terms" error={errors.terms?.message} help="Delivery, packing, payment and quality terms for the supplier">
        <Textarea rows={3} maxLength={1000} {...a11y('terms', errors.terms)} {...register('terms')} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={isSubmitting}>Save purchase order</Button>
        <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>
      </div>
      <input type="hidden" {...register('expectedVersion', { valueAsNumber: true })} />
    </form>
  );
}
