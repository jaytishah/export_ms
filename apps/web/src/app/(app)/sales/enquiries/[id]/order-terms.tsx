'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { OrderTermsSchema, type OrderTermsInput, type TradeWorkspace } from '@jahaaz/shared';
import { Button, DocField, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtDate } from '@/lib/format';

type Order = NonNullable<TradeWorkspace['order']>;

/** Ports, destination and shipment conditions of the sales order; they print on the invoice and packing list. */
export function OrderTerms({ order, canWrite, defaultDestination, onSave }: {
  order: Order; canWrite: boolean; defaultDestination: string; onSave: (terms: OrderTermsInput) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const printed = order.printedTerms;
  if (editing) {
    return <TermsForm order={order} defaultDestination={defaultDestination} onCancel={() => setEditing(false)}
      onSave={async (terms) => { if (await onSave(terms)) setEditing(false); }} />;
  }
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold">Order terms</h3>
        {canWrite && <Button type="button" size="sm" onClick={() => setEditing(true)}>{printed ? 'Edit terms' : 'Set terms'}</Button>}
      </div>
      {printed ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <DocField label="Port of loading" value={printed.loadingPort} />
          <DocField label="Port of discharge" value={printed.dischargePort} />
          <DocField label="Final destination" value={printed.finalDestination} />
          <DocField label="Shipment" value={`Partial ${printed.partialShipment ? 'allowed' : 'not allowed'} · Transhipment ${printed.transhipment ? 'allowed' : 'not allowed'}`} />
          <DocField label="Quantity tolerance" value={`±${printed.tolerancePct}%`} />
          <DocField label="Latest shipment" value={printed.latestShipment ? fmtDate(printed.latestShipment) : '—'} />
          {printed.inspection && <DocField label="Inspection" value={printed.inspection} />}
        </div>
      ) : <p className="text-[13px] text-muted">Set ports and shipment terms before issuing export documents.</p>}
    </div>
  );
}

function TermsForm({ order, defaultDestination, onSave, onCancel }: {
  order: Order; defaultDestination: string; onSave: (terms: OrderTermsInput) => Promise<void>; onCancel: () => void;
}) {
  const ports = useQuery({
    queryKey: ['order-term-ports'],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/port${qs({ pageSize: 500 })}`),
  });
  const clauses = useQuery({
    queryKey: ['order-term-clauses'],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/term${qs({ 'f.kind': 'clause', pageSize: 200 })}`),
  });
  const current = order.terms;
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<OrderTermsInput>({
    resolver: zodResolver(OrderTermsSchema),
    defaultValues: {
      expectedVersion: order.version,
      loadingPortId: current?.loadingPortId ?? '', dischargePortId: current?.dischargePortId ?? '',
      finalDestination: current?.finalDestination ?? defaultDestination, latestShipment: current?.latestShipment ?? '',
      partialShipment: current?.partialShipment ?? false, transhipment: current?.transhipment ?? true,
      tolerancePct: current?.tolerancePct ?? '5', inspection: current?.inspection ?? '', clauseIds: current?.clauseIds ?? [],
    },
  });
  if (ports.isPending) return <Spinner label="Loading ports" />;
  if (!ports.data) return <ErrorNote error={ports.error} />;
  const portOptions = (indian: boolean) => ports.data.rows
    .filter((row) => indian === String(row.unlocode).startsWith('IN'))
    .map((row) => <option key={row.id} value={row.id}>{String(row.name)} ({String(row.unlocode)})</option>);
  const described = (name: keyof OrderTermsInput) => ({
    id: `terms-${name}`, 'aria-invalid': !!errors[name], 'aria-describedby': errors[name] ? `terms-${name}-err` : undefined,
  });

  return (
    <form className="space-y-3 border-t border-line pt-3" noValidate onSubmit={handleSubmit(onSave)}>
      <h3 className="text-[13px] font-semibold">Order terms</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Port of loading" htmlFor="terms-loadingPortId" error={errors.loadingPortId?.message} required>
          <Select {...described('loadingPortId')} {...register('loadingPortId')}><option value="">Select port</option>{portOptions(true)}</Select>
        </Field>
        <Field label="Port of discharge" htmlFor="terms-dischargePortId" error={errors.dischargePortId?.message} required>
          <Select {...described('dischargePortId')} {...register('dischargePortId')}><option value="">Select port</option>{portOptions(false)}</Select>
        </Field>
        <Field label="Final destination" htmlFor="terms-finalDestination" error={errors.finalDestination?.message} required>
          <Input maxLength={160} {...described('finalDestination')} {...register('finalDestination')} />
        </Field>
        <Field label="Latest shipment date" htmlFor="terms-latestShipment" error={errors.latestShipment?.message}>
          <Input type="date" {...described('latestShipment')} {...register('latestShipment')} />
        </Field>
        <Field label="Quantity tolerance (%)" htmlFor="terms-tolerancePct" error={errors.tolerancePct?.message} required>
          <Input inputMode="decimal" {...described('tolerancePct')} {...register('tolerancePct')} />
        </Field>
        <Field label="Inspection" htmlFor="terms-inspection" error={errors.inspection?.message} help="Agency or buyer inspection, if any">
          <Input maxLength={160} {...described('inspection')} {...register('inspection')} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" {...register('partialShipment')} /> Partial shipment allowed</label>
        <label className="flex items-center gap-2"><input type="checkbox" {...register('transhipment')} /> Transhipment allowed</label>
      </div>
      {!!clauses.data?.rows.length && (
        <fieldset className="space-y-1.5">
          <legend className="text-xs font-medium text-muted">Contract clauses (printed on the sales contract)</legend>
          {clauses.data.rows.map((row) => (
            <label key={row.id} className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" className="mt-0.5" value={row.id} {...register('clauseIds')} /> {String(row.name)}
            </label>
          ))}
        </fieldset>
      )}
      <p className="text-xs text-muted">Changing terms marks issued export documents out of date.</p>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={isSubmitting}>Save terms</Button>
        <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
