'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { PURCHASE_STATUS_LABELS, type PurchaseOrderView, type PurchaseStatus } from '@jahaaz/shared';
import { PurchaseOrderForm } from '@/components/purchase-order-form';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { InvoiceCheck } from './invoice-check';
import { Receipts, ReceiveGoods } from './receive';

const tone: Record<PurchaseStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { draft: 'neutral', approved: 'accent', sent: 'accent', closed: 'ok', cancelled: 'warn' };

export default function PurchaseOrderPage() {
  const { id } = useParams<{ id: string }>();
  const path = `/v1/purchasing/orders/${id}`;
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const can = (p: string) => !!me?.permissions.includes(p);
  const po = useQuery({ queryKey: [path], queryFn: () => api<PurchaseOrderView>(path) });
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: (body: { action: string; reason?: string }) => api(`${path}/status`, { method: 'POST', json: { ...body, version: po.data!.version } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [path] }),
  });
  if (po.isPending) return <Spinner />;
  if (!po.data) return <ErrorNote error={po.error} />;
  const o = po.data;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/purchasing" className="hover:underline">Purchase orders</Link>} title={o.number}
        actions={<Badge tone={tone[o.status]}>{PURCHASE_STATUS_LABELS[o.status]}</Badge>}>
        <p className="mt-0.5 text-[13px] text-muted">{o.supplierName}</p>
      </PageHeader>
      <ErrorNote error={act.error} />
      {editing ? (
        <Card>
          <PurchaseOrderForm
            initial={{
              expectedVersion: o.version, entityId: o.entityId, supplierId: o.supplierId, salesOrderId: o.salesOrder?.id ?? '',
              deliveryLocationId: o.deliveryLocationId, expectedDate: o.expectedDate, terms: o.terms ?? '',
              lines: o.lines.map(({ productId, quantity, unitPrice, gstPct }) => ({ productId, quantity: fmtQuantity(quantity).replace(/,/g, ''), unitPrice: unitPrice.replace(/\.?0+$/, ''), gstPct })),
            }}
            productLabels={Object.fromEntries(o.lines.map((l) => [l.productId, `${l.sku} · ${l.description}`]))}
            onCancel={() => setEditing(false)}
            onSave={async (values) => {
              await api(path, { method: 'PUT', json: values });
              setEditing(false);
              await queryClient.invalidateQueries({ queryKey: [path] });
            }} />
        </Card>
      ) : (
        <Card>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <DocField label="Buying entity" value={o.entityName} />
              <DocField label="Deliver to" value={o.deliveryLocation} />
              <DocField label="Delivery by" value={fmtDate(o.expectedDate)} />
              <DocField label="For export order" value={o.salesOrder
                ? (can('buyers.read') ? <Link className="text-accent-700 hover:underline" href={`/sales/enquiries/${o.salesOrder.enquiryId}`}>{o.salesOrder.number}</Link> : o.salesOrder.number)
                : '—'} />
            </div>
            <div className="overflow-x-auto rounded-md border border-line">
              <table className="w-full min-w-[640px] text-left text-[13px]">
                <thead className="bg-paper text-xs text-muted">
                  <tr><th scope="col" className="px-3 py-2">Item</th><th scope="col" className="px-3 py-2 text-right">Quantity</th>
                    <th scope="col" className="px-3 py-2 text-right">Rate (INR)</th><th scope="col" className="px-3 py-2 text-right">GST</th>
                    <th scope="col" className="px-3 py-2 text-right">Total (INR)</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {o.lines.map((l) => (
                    <tr key={l.lineId}>
                      <td className="px-3 py-2">{l.description}<span className="block text-xs text-muted">{l.sku}</span></td>
                      <td className="tnum px-3 py-2 text-right">{fmtQuantity(l.quantity)} {l.unit}{Number(l.receivedQty) > 0 && <span className="block text-xs text-muted">{fmtQuantity(l.receivedQty)} received</span>}</td>
                      <td className="tnum px-3 py-2 text-right">{fmtAmount(l.unitPrice, 4).replace(/\.?0+$/, '')}</td>
                      <td className="tnum px-3 py-2 text-right">{l.gstPct}%</td>
                      <td className="tnum px-3 py-2 text-right">{fmtAmount(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="tnum text-right text-[13px]">Taxable INR {fmtAmount(o.taxable)} · GST INR {fmtAmount(o.gst)} · <strong>Total INR {fmtAmount(o.total)}</strong></p>
            {o.terms && <p className="whitespace-pre-line text-[13px]"><span className="text-muted">Terms </span>{o.terms}</p>}
            <Receipts po={o} />
            {o.status === 'sent' && can('inventory.write') && (
              <ReceiveGoods key={o.version} po={o} onDone={() => void queryClient.invalidateQueries({ queryKey: [path] })} />
            )}
            {o.cancelReason && <p className="text-[13px]"><span className="text-muted">Cancelled: </span>{o.cancelReason}</p>}
            <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
              {o.status === 'draft' && can('purchase.write') && <Button type="button" onClick={() => setEditing(true)}>Edit</Button>}
              {o.status === 'draft' && can('purchase.approve') && <Button type="button" variant="primary" busy={act.isPending} onClick={() => act.mutate({ action: 'approve' })}>Approve</Button>}
              {o.status === 'approved' && can('purchase.write') && <Button type="button" variant="primary" busy={act.isPending} onClick={() => act.mutate({ action: 'mark_sent' })}>Mark sent to supplier</Button>}
              {o.status === 'sent' && can('purchase.write') && <Button type="button" busy={act.isPending} onClick={() => act.mutate({ action: 'close' })}>Close</Button>}
              {o.status !== 'draft' && <a className="inline-flex h-8 items-center text-[13px] font-medium text-accent-700 hover:underline" href={`/api${path}/pdf`}>Download PDF</a>}
              {['draft', 'approved', 'sent'].includes(o.status) && can('purchase.write') && (
                <form className="ml-auto flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate({ action: 'cancel', reason }); }}>
                  <Field label="Cancellation reason" htmlFor="po-cancel"><Input id="po-cancel" value={reason} maxLength={240} onChange={(e) => setReason(e.target.value)} /></Field>
                  <Button type="submit" busy={act.isPending}>Cancel order</Button>
                </form>
              )}
            </div>
          </div>
        </Card>
      )}
      {!editing && o.receipts.length > 0 && can('purchase.read') && <InvoiceCheck key={o.version} order={o} />}
    </div>
  );
}
