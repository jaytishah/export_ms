'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Dec, REALISATION_LABELS, allocateRemittance, incentive, type RealisationRow, type RealisationStatus, type RemittanceRow } from '@jahaaz/shared';
import { Badge, Button, Card, DocField, Empty, ErrorNote, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';

const TONE: Record<RealisationStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { not_shipped: 'neutral', open: 'accent', part_realised: 'accent', realised: 'ok', overdue: 'warn' };
const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

function Headline({ rows }: { rows: RealisationRow[] }) {
  const byCur = new Map<string, Dec>();
  for (const r of rows) if (r.status !== 'not_shipped') byCur.set(r.currency, (byCur.get(r.currency) ?? new Dec(0)).plus(r.outstandingFc));
  const overdue = rows.filter((r) => r.status === 'overdue').length;
  const soon = rows.filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 60 && r.status !== 'realised').length;
  const realised = rows.filter((r) => r.status === 'realised').length;
  const tile = (label: string, value: string, sub: string) => (
    <div className="min-w-0 px-4 py-3">
      <span className="block text-[11px] font-medium tracking-[0.06em] text-navy-300 uppercase">{label}</span>
      <span className="tnum mt-1 block truncate text-2xl font-semibold text-white">{value}</span>
      <span className="block truncate text-xs text-navy-300">{sub}</span>
    </div>
  );
  const first = [...byCur.entries()][0];
  return (
    <section className="grid grid-cols-2 divide-white/10 overflow-hidden rounded-xl bg-gradient-to-br from-navy-950 via-navy-900 to-accent-800 p-2 lg:grid-cols-4 lg:divide-x">
      {tile('Awaiting realisation', first ? `${first[0]} ${fmtAmount(first[1].toFixed(2), 0)}` : '—', byCur.size > 1 ? `+ ${[...byCur.entries()].slice(1).map(([c, v]) => `${c} ${fmtAmount(v.toFixed(2), 0)}`).join(', ')}` : 'Shipped, not yet paid')}
      {tile('Overdue', String(overdue), 'Past the FEMA deadline')}
      {tile('Due in 60 days', String(soon), 'Chase these buyers now')}
      {tile('Fully realised', String(realised), `Of ${rows.length} shipments`)}
    </section>
  );
}

function Register({ rows }: { rows: RealisationRow[] }) {
  if (!rows.length) return <Card><Empty title="No shipments yet">Shipments appear here once a sales order is confirmed. Record the departure milestone on the <Link className="font-medium text-accent-700 hover:underline" href="/shipments">shipment</Link> to start its realisation clock.</Empty></Card>;
  return (
    <Card flush title="Realisation register" className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-left text-[13px]">
        <thead className="bg-paper text-xs text-muted">
          <tr>{['Shipment', 'Buyer', 'Invoice', 'Realised', 'Outstanding', 'Shipped', 'Due by', 'Status'].map((h, i) => <th key={h} scope="col" className={`px-4 py-2 ${i >= 2 && i <= 4 ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => {
            const pct = new Dec(r.invoiceFc).gt(0) ? new Dec(r.realisedFc).div(r.invoiceFc).times(100).toNumber() : 0;
            return (
              <tr key={r.shipmentId}>
                <td className="px-4 py-2.5"><Link className="ref font-medium text-accent-700 hover:underline" href={`/shipments/${r.shipmentId}`}>{r.shipmentNumber}</Link><span className="block text-xs text-muted">{r.salesOrderNumber}</span></td>
                <td className="px-4 py-2.5">{r.buyerName}</td>
                <td className="tnum px-4 py-2.5 text-right">{r.currency} {fmtAmount(r.invoiceFc)}</td>
                <td className="tnum px-4 py-2.5 text-right">
                  {fmtAmount(r.realisedFc)}
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-navy-100"><span className="block h-full rounded-full bg-accent-600" style={{ width: `${Math.min(100, pct)}%` }} /></span>
                </td>
                <td className={`tnum px-4 py-2.5 text-right font-medium ${r.status === 'overdue' ? 'text-bad' : ''}`}>{fmtAmount(r.outstandingFc)}</td>
                <td className="px-4 py-2.5">{r.shippedOn ? fmtDate(r.shippedOn) : '—'}</td>
                <td className="px-4 py-2.5">{r.dueOn ? <>{fmtDate(r.dueOn)}<span className={`block text-xs ${r.daysLeft! < 0 ? 'text-bad' : r.daysLeft! <= 60 ? 'text-warn' : 'text-muted'}`}>{r.daysLeft! < 0 ? `${-r.daysLeft!} days late` : `${r.daysLeft} days left`}</span></> : '—'}</td>
                <td className="px-4 py-2.5"><Badge tone={TONE[r.status]}>{REALISATION_LABELS[r.status]}</Badge></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function RecordRemittance({ rows }: { rows: RealisationRow[] }) {
  const queryClient = useQueryClient();
  const currencies = [...new Set(rows.map((r) => r.currency).filter(Boolean))];
  const [f, setF] = useState({ receivedOn: todayIst(), currency: currencies[0] ?? 'USD', amountFc: '', inrRate: '', bankChargesFc: '0', reference: '', irmNumber: '' });
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const open = rows.filter((r) => r.currency === f.currency && new Dec(r.outstandingFc).gt(0) && r.status !== 'not_shipped');
  const autoFill = () => {
    if (!/^\d+(\.\d+)?$/.test(f.amountFc) || !/^\d+(\.\d+)?$/.test(f.bankChargesFc || '0')) return;
    const net = Dec.max(new Dec(f.amountFc).minus(f.bankChargesFc || '0'), 0).toFixed(2);
    const r = allocateRemittance(net, open.map((o) => ({ id: o.shipmentId, outstandingFc: o.outstandingFc, dueOn: o.dueOn })));
    setAlloc(Object.fromEntries(r.lines.map((l) => [l.id, l.amountFc])));
  };
  const save = useMutation({
    mutationFn: () => api('/v1/finance/remittances', { method: 'POST', json: {
      ...f, irmNumber: f.irmNumber || undefined,
      allocations: Object.entries(alloc).filter(([, v]) => /[1-9]/.test(v)).map(([shipmentId, amountFc]) => ({ shipmentId, amountFc })),
    } }),
    onSuccess: async () => {
      setF({ ...f, amountFc: '', inrRate: '', reference: '', irmNumber: '', bankChargesFc: '0' }); setAlloc({});
      await queryClient.invalidateQueries({ queryKey: ['finance'] });
    },
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="Record a payment from a buyer">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Received on" htmlFor="rm-on" required><Input id="rm-on" type="date" value={f.receivedOn} onChange={set('receivedOn')} /></Field>
          <Field label="Currency" htmlFor="rm-cur" required>
            <Select id="rm-cur" value={f.currency} onChange={(e) => { setAlloc({}); set('currency')(e); }}>
              {(currencies.length ? currencies : ['USD']).map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Amount received" htmlFor="rm-amt" required><Input id="rm-amt" inputMode="decimal" value={f.amountFc} onChange={set('amountFc')} /></Field>
          <Field label="Bank charges deducted" htmlFor="rm-chg"><Input id="rm-chg" inputMode="decimal" value={f.bankChargesFc} onChange={set('bankChargesFc')} /></Field>
          <Field label="Bank's INR rate" htmlFor="rm-rate" required><Input id="rm-rate" inputMode="decimal" value={f.inrRate} onChange={set('inrRate')} /></Field>
          <Field label="UTR / SWIFT reference" htmlFor="rm-ref" required><Input id="rm-ref" value={f.reference} onChange={set('reference')} /></Field>
          <Field label="Bank IRM reference" help="Your self-certified e-BRC on the DGFT portal cites this IRM" htmlFor="rm-irm" className="col-span-2"><Input id="rm-irm" value={f.irmNumber} onChange={set('irmNumber')} /></Field>
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium text-muted">Against shipments ({f.currency})</span>
            <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={autoFill}>Fill earliest due first</button></div>
          {!open.length ? <p className="text-[13px] text-muted">No shipped {f.currency} invoices are waiting for payment; the amount will be kept as unallocated.</p> : (
            <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
              {open.map((o) => (
                <li key={o.shipmentId} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-2 px-3 py-1.5">
                  <span className="min-w-0 truncate"><span className="ref">{o.shipmentNumber}</span> · {o.buyerName}<span className="block text-xs text-muted">Owes {fmtAmount(o.outstandingFc)}{o.dueOn ? ` · due ${fmtDate(o.dueOn)}` : ''}</span></span>
                  <Input aria-label={`Amount for ${o.shipmentNumber}`} inputMode="decimal" value={alloc[o.shipmentId] ?? ''} onChange={(e) => setAlloc({ ...alloc, [o.shipmentId]: e.target.value })} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" variant="primary" busy={save.isPending}>Record payment</Button>
      </form>
    </Card>
  );
}

function Remittances({ list }: { list: RemittanceRow[] }) {
  return (
    <Card title="Payments received">
      {!list.length ? <p className="text-[13px] text-muted">No payments recorded yet.</p> : (
        <ul className="divide-y divide-line text-[13px]">
          {list.map((r) => (
            <li key={r.id} className="py-2">
              <div className="flex justify-between gap-3"><span className="font-medium">{r.currency} {fmtAmount(r.amountFc)}</span><span className="text-muted">{fmtDate(r.receivedOn)}</span></div>
              <div className="text-xs text-muted">INR {fmtAmount(r.amountInr)} at {r.inrRate} · {r.reference}{r.irmNumber ? ` · IRM ${r.irmNumber}` : ''}</div>
              <div className="text-xs">{r.shipments.length ? `Against ${r.shipments.join(', ')}` : 'Not allocated'}{new Dec(r.unallocatedFc).gt(0) ? <span className="text-warn"> · {fmtAmount(r.unallocatedFc)} unallocated</span> : ''}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function IncentiveCard() {
  const [f, setF] = useState({ scheme: 'rodtep' as 'rodtep' | 'drawback' | 'rosctl', fobInr: '1000000', quantity: '5000', ratePct: '0.9', capPerUnitInr: '' });
  let out: ReturnType<typeof incentive> | null = null;
  try { out = incentive(f); } catch { out = null; }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card id="incentives" title="Export incentive estimate">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Scheme"><Select value={f.scheme} onChange={set('scheme')}><option value="rodtep">RoDTEP</option><option value="rosctl">RoSCTL</option><option value="drawback">Duty drawback (AIR)</option></Select></Field>
        <Field label="FOB value (INR)"><Input inputMode="decimal" value={f.fobInr} onChange={set('fobInr')} /></Field>
        <Field label="Quantity (schedule unit)"><Input inputMode="decimal" value={f.quantity} onChange={set('quantity')} /></Field>
        <Field label="Rate % of FOB"><Input inputMode="decimal" value={f.ratePct} onChange={set('ratePct')} /></Field>
        <Field label="Cap per unit (INR)" help="Blank if the schedule has none"><Input inputMode="decimal" value={f.capPerUnitInr} onChange={set('capPerUnitInr')} /></Field>
      </div>
      {out ? (
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-paper p-3">
          <DocField label="Estimated benefit" value={<b>INR {fmtAmount(out.amountInr)}</b>} />
          <DocField label="Limited by" value={out.cappedBy === 'unit_cap' ? 'Per-unit cap' : 'Rate'} />
        </div>
      ) : <p className="mt-4 text-[13px] text-bad">Enter numbers in every field.</p>}
      <p className="mt-2 text-xs text-muted">Take the rate and cap for the HS code from the current schedule. Claim through ICEGATE against the shipping bill.</p>
    </Card>
  );
}

export default function FinancePage() {
  const { data: me } = useMe();
  const allowed = !!me?.permissions.includes('finance.read');
  const reg = useQuery({ queryKey: ['finance', 'realisation'], queryFn: () => api<RealisationRow[]>('/v1/finance/realisation'), enabled: allowed });
  const rem = useQuery({ queryKey: ['finance', 'remittances'], queryFn: () => api<RemittanceRow[]>('/v1/finance/remittances'), enabled: allowed });
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view finance.')} />;
  return (
    <div className="space-y-4">
      <PageHeader title="Ledger & realisation"><p className="mt-0.5 text-[13px] text-muted">Export proceeds against FEMA deadlines, payments from buyers, and incentive estimates.</p></PageHeader>
      <ErrorNote error={reg.error ?? rem.error} />
      {reg.isPending ? <Spinner /> : reg.data && (
        <>
          <Headline rows={reg.data} />
          <Register rows={reg.data} />
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {me?.permissions.includes('finance.write') && <RecordRemittance key={reg.dataUpdatedAt} rows={reg.data} />}
            <div className="space-y-4"><Remittances list={rem.data ?? []} /><IncentiveCard /></div>
          </div>
        </>
      )}
    </div>
  );
}
