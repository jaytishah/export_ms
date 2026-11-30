'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { StockBalance, StockMovement } from '@jahaaz/shared';
import { Button, Dialog, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtDateTime, fmtQuantity } from '@/lib/format';

const KIND_LABEL: Record<StockMovement['kind'], string> = { receipt: 'Goods receipt', adjustment: 'Adjustment', issue: 'Issue', transfer: 'Transfer' };

type Mode = 'adjust' | 'move' | 'history';

/** Row actions on a stock balance: adjust with a reason, move to another location, or see every movement. */
export function StockActions({ row, canWrite }: { row: StockBalance; canWrite: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const what = `${row.sku} at ${row.locationName}${row.batch ? `, batch ${row.batch}` : ''}`;
  return (
    <div className="flex justify-end gap-2 whitespace-nowrap">
      {canWrite && <button type="button" className="text-xs font-medium text-teal-700 hover:underline" onClick={() => setMode('adjust')} aria-label={`Adjust ${what}`}>Adjust</button>}
      {canWrite && <button type="button" className="text-xs font-medium text-teal-700 hover:underline" onClick={() => setMode('move')} aria-label={`Move ${what}`}>Move</button>}
      <button type="button" className="text-xs font-medium text-teal-700 hover:underline" onClick={() => setMode('history')} aria-label={`History of ${what}`}>History</button>
      <Dialog open={mode !== null} onOpenChange={(open) => { if (!open) setMode(null); }} wide={mode === 'history'}
        title={mode === 'adjust' ? `Adjust ${row.sku}` : mode === 'move' ? `Move ${row.sku}` : `Movements of ${row.sku}`}>
        <p className="mb-3 text-[13px] text-muted">{row.locationName}{row.batch ? ` · batch ${row.batch}` : ''} · {fmtQuantity(row.quantity)} {row.unit} on hand</p>
        {mode === 'adjust' && <Adjust row={row} onDone={() => setMode(null)} />}
        {mode === 'move' && <Move row={row} onDone={() => setMode(null)} />}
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
