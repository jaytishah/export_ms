'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Dec, GoodsReceiptSchema, type GoodsReceiptInput, type PurchaseOrderView } from '@jahaaz/shared';
import { Button, ErrorNote, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';

const open = (line: PurchaseOrderView['lines'][number]) => new Dec(line.quantity).minus(line.receivedQty).toFixed(6).replace(/\.?0+$/, '');

/** Goods receipt form: one row per PO line with what arrived, what passed, why the rest failed, and the batch. */
export function ReceiveGoods({ po, onDone }: { po: PurchaseOrderView; onDone: () => void }) {
  const lines = po.lines.filter((line) => new Dec(open(line)).gt(0));
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<GoodsReceiptInput>({
    resolver: zodResolver(GoodsReceiptSchema),
    defaultValues: {
      poVersion: po.version, receivedOn: new Date().toISOString().slice(0, 10), supplierChallan: '',
      lines: lines.map((line) => ({ poLineId: line.lineId, receivedQty: open(line), acceptedQty: open(line), rejectReason: '', batch: '' })),
    },
  });
  const [error, setError] = useState<unknown>();
  const save = handleSubmit(async (values) => {
    setError(null);
    try { await api(`/v1/purchasing/orders/${po.id}/receipts`, { method: 'POST', json: values }); onDone(); } catch (e) { setError(e); }
  });
  return (
    <form className="space-y-3 border-t border-line pt-3" noValidate onSubmit={save}>
      <h3 className="text-[13px] font-semibold">Receive goods at {po.deliveryLocation}</h3>
      <ErrorNote error={error ?? (errors.lines?.message ? new Error(errors.lines.message) : null)} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Received on" htmlFor="grn-date" error={errors.receivedOn?.message} required><Input type="date" id="grn-date" {...register('receivedOn')} /></Field>
        <Field label="Supplier challan no." htmlFor="grn-challan"><Input id="grn-challan" maxLength={60} {...register('supplierChallan')} /></Field>
      </div>
      {lines.map((line, i) => {
        const err = errors.lines?.[i];
        const id = (name: string) => `grn-${i}-${name}`;
        return (
          <fieldset key={line.lineId} className="grid items-start gap-2 rounded-md border border-line p-2.5 md:grid-cols-[1.4fr_0.8fr_0.8fr_1.2fr_0.9fr]">
            <legend className="sr-only">{line.sku}</legend>
            <div className="text-[13px]"><p className="font-medium">{line.sku}</p><p className="text-xs text-muted">{fmtQuantity(open(line))} {line.unit} open</p></div>
            <Field label="Received" htmlFor={id('received')} error={err?.receivedQty?.message}><Input id={id('received')} inputMode="decimal" {...register(`lines.${i}.receivedQty`)} /></Field>
            <Field label="Accepted" htmlFor={id('accepted')} error={err?.acceptedQty?.message}><Input id={id('accepted')} inputMode="decimal" {...register(`lines.${i}.acceptedQty`)} /></Field>
            <Field label="Reject reason" htmlFor={id('reason')} error={err?.rejectReason?.message}><Input id={id('reason')} maxLength={240} {...register(`lines.${i}.rejectReason`)} /></Field>
            <Field label="Batch / lot" htmlFor={id('batch')}><Input id={id('batch')} maxLength={60} {...register(`lines.${i}.batch`)} /></Field>
          </fieldset>
        );
      })}
      <Button type="submit" variant="primary" busy={isSubmitting}>Record goods receipt</Button>
    </form>
  );
}

export function Receipts({ po }: { po: PurchaseOrderView }) {
  if (!po.receipts.length) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <h3 className="text-[13px] font-semibold">Goods receipts</h3>
      <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
        {po.receipts.map((r) => (
          <li key={r.id} className="space-y-1 px-3 py-2">
            <p><span className="font-medium">{r.number}</span><span className="text-muted"> · {fmtDate(r.receivedOn)} · {r.locationName}{r.supplierChallan ? ` · challan ${r.supplierChallan}` : ''}</span></p>
            {r.lines.map((l, i) => (
              <p key={i} className="text-xs text-muted">
                {l.sku}: received {fmtQuantity(l.receivedQty)} {l.unit}, accepted {fmtQuantity(l.acceptedQty)}
                {new Dec(l.rejectedQty).gt(0) && `, rejected ${fmtQuantity(l.rejectedQty)} (${l.rejectReason})`}{l.batch ? ` · batch ${l.batch}` : ''}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
