'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { StockBalance, StockMovement, StockReservationView } from '@jahaaz/shared';
import { Button, Dialog, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtDateTime, fmtQuantity } from '@/lib/format';

const KIND_LABEL: Record<StockMovement['kind'], string> = { receipt: 'Goods receipt', adjustment: 'Adjustment', issue: 'Issue to production', transfer: 'Transfer', production: 'Production output', job_work: 'Job work' };

type Mode = 'adjust' | 'move' | 'reserve' | 'history';

/** Row actions on a stock balance: adjust with a reason, move to another location, or see every movement. */
export function StockActions({ row, canWrite }: { row: StockBalance; canWrite: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const what = `${row.sku} at ${row.locationName}${row.batch ? `, batch ${row.batch}` : ''}`;
  return (
    <div className="flex justify-end gap-2 whitespace-nowrap">
      {canWrite && <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => setMode('adjust')} aria-label={`Adjust ${what}`}>Adjust</button>}
      {canWrite && <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => setMode('move')} aria-label={`Move ${what}`}>Move</button>}
      {canWrite && <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => setMode('reserve')} aria-label={`Reserve ${what}`}>Reserve</button>}
      <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => setMode('history')} aria-label={`History of ${what}`}>History</button>
      <Dialog open={mode !== null} onOpenChange={(open) => { if (!open) setMode(null); }} wide={mode === 'history'}
        title={mode === 'adjust' ? `Adjust ${row.sku}` : mode === 'move' ? `Move ${row.sku}` : mode === 'reserve' ? `Reserve ${row.sku}` : `Movements of ${row.sku}`}>
        <p className="mb-3 text-[13px] text-muted">{row.locationName}{row.batch ? ` · batch ${row.batch}` : ''} · {fmtQuantity(row.quantity)} {row.unit} on hand · {fmtQuantity(row.available)} available</p>
        {mode === 'adjust' && <Adjust row={row} onDone={() => setMode(null)} />}
        {mode === 'move' && <Move row={row} onDone={() => setMode(null)} />}
        {mode === 'reserve' && <Reserve row={row} />}
        {mode === 'history' && <History row={row} />}
      </Dialog>
    </div>
  );
}

function useStockWrite(path: string, onDone: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: object) => api(path, { method: 'POST', json: body }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['stock'] }); onDone(); },
  });
}

function Adjust({ row, onDone }: { row: StockBalance; onDone: () => void }) {
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const save = useStockWrite('/v1/inventory/adjustments', onDone);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate({ productId: row.productId, locationId: row.locationId, batch: row.batch ?? '', quantity, reason }); }}>
      <Field label={`Change (${row.unit})`} htmlFor="adj-qty" help="Negative to reduce stock, for example -5">
        <Input id="adj-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
      </Field>
      <Field label="Reason" htmlFor="adj-reason" required><Input id="adj-reason" maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      <ErrorNote error={save.error} />
      <Button type="submit" variant="primary" busy={save.isPending}>Record adjustment</Button>
    </form>
  );
}

function Move({ row, onDone }: { row: StockBalance; onDone: () => void }) {
  const locations = useQuery({ queryKey: ['stock-locations'], queryFn: () => api<ListResponse<Row>>(`/v1/masters/location${qs({ pageSize: 500 })}`) });
  const [to, setTo] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const save = useStockWrite('/v1/inventory/transfers', onDone);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate({ productId: row.productId, fromLocationId: row.locationId, toLocationId: to, batch: row.batch ?? '', quantity, note }); }}>
      <Field label="To location" htmlFor="move-to" required>
        <Select id="move-to" value={to} onChange={(e) => setTo(e.target.value)} required>
          <option value="">Select location</option>
          {locations.data?.rows.filter((l) => l.id !== row.locationId).map((l) => <option key={l.id} value={l.id}>{String(l.name)}</option>)}
        </Select>
      </Field>
      <Field label={`Quantity (${row.unit})`} htmlFor="move-qty" required><Input id="move-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <Field label="Note" htmlFor="move-note"><Input id="move-note" maxLength={240} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorNote error={save.error ?? locations.error} />
      <Button type="submit" variant="primary" busy={save.isPending}>Move stock</Button>
    </form>
  );
}

function Reserve({ row }: { row: StockBalance }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const orders = useQuery({ queryKey: ['reserve-orders', q], queryFn: () => api<{ id: string; number: string; buyerName: string }[]>(`/v1/inventory/reservations/orders${qs({ q })}`) });
  const held = useQuery({
    queryKey: ['stock-reservations', row.productId],
    queryFn: () => api<StockReservationView[]>(`/v1/inventory/reservations${qs({ productId: row.productId })}`),
  });
  const [order, setOrder] = useState('');
  const [quantity, setQuantity] = useState('');
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['stock'] }), queryClient.invalidateQueries({ queryKey: ['stock-reservations'] })]);
  const save = useMutation({
    mutationFn: () => api('/v1/inventory/reservations', { method: 'POST', json: { salesOrderId: order, productId: row.productId, locationId: row.locationId, batch: row.batch ?? '', quantity } }),
    onSuccess: async () => { setQuantity(''); await refresh(); },
  });
  const release = useMutation({ mutationFn: (id: string) => api(`/v1/inventory/reservations/${id}/release`, { method: 'POST' }), onSuccess: refresh });
  const here = held.data?.filter((r) => r.locationName === row.locationName && r.batch === row.batch) ?? [];
  return (
    <div className="space-y-4">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Sales order" htmlFor="res-order" required>
          <Input aria-label="Search sales orders" placeholder="Search order number or buyer" value={q} onChange={(e) => setQ(e.target.value)} className="mb-1" />
          <Select id="res-order" value={order} onChange={(e) => setOrder(e.target.value)} required>
            <option value="">Select sales order</option>
            {orders.data?.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.buyerName}</option>)}
          </Select>
        </Field>
        <Field label={`Quantity (${row.unit})`} htmlFor="res-qty" required><Input id="res-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
        <ErrorNote error={save.error ?? orders.error} />
        <Button type="submit" variant="primary" busy={save.isPending}>Reserve stock</Button>
      </form>
      {here.length > 0 && (
        <div>
          <h3 className="mb-1 text-xs font-medium text-muted">Held here</h3>
          <ul className="divide-y divide-line text-[13px]">
            {here.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                <span><span className="ref">{r.salesOrderNumber}</span><span className="block text-xs text-muted">{r.createdBy ?? 'System'} · {fmtDateTime(r.createdAt)}</span></span>
                <span className="tnum">{fmtQuantity(r.quantity)} {row.unit}</span>
                <button type="button" className="text-xs font-medium text-accent-700 hover:underline" disabled={release.isPending} onClick={() => release.mutate(r.id)}>Release</button>
              </li>
            ))}
          </ul>
          <ErrorNote error={release.error} />
        </div>
      )}
    </div>
  );
}

function History({ row }: { row: StockBalance }) {
  const list = useQuery({
    queryKey: ['stock-movements', row.productId, row.locationId],
    queryFn: () => api<StockMovement[]>(`/v1/inventory/movements${qs({ productId: row.productId, locationId: row.locationId })}`),
  });
  if (list.isPending) return <Spinner label="Loading movements" />;
  if (!list.data) return <ErrorNote error={list.error} />;
  return (
    <ul className="divide-y divide-line text-[13px]">
      {list.data.map((m) => (
        <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
          <span>
            <span className="font-medium">{KIND_LABEL[m.kind]}</span>
            {m.reference && <span className="ref text-muted"> · {m.reference}</span>}
            {m.batch && <span className="text-muted"> · batch {m.batch}</span>}
            {m.note && <span className="block text-xs text-muted">{m.note}</span>}
          </span>
          <span className="text-right">
            <span className={`tnum font-medium ${m.quantity.startsWith('-') ? 'text-bad' : 'text-ok'}`}>{m.quantity.startsWith('-') ? '' : '+'}{fmtQuantity(m.quantity)} {row.unit}</span>
            <span className="block text-xs text-muted">{m.createdBy ?? 'System'} · {fmtDateTime(m.createdAt)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
