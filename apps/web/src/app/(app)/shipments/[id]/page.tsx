'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  MILESTONES, SHIPMENT_MODES, SHIPMENT_MODE_LABELS, SHIPMENT_STATES, SHIPMENT_STATE_LABELS,
  type MilestoneKey, type ShipmentBooking, type ShipmentContainer, type ShipmentView,
} from '@jahaaz/shared';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { STATE_TONE } from '../state-tone';

const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Progress strip across the physical lifecycle (D-12). */
function Progress({ state }: { state: ShipmentView['state'] }) {
  const at = SHIPMENT_STATES.indexOf(state);
  return (
    <ol className="flex flex-wrap gap-1" aria-label="Shipment progress">
      {SHIPMENT_STATES.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined}
          className={cx('rounded-full px-2.5 py-1 text-[11px] font-medium', i < at ? 'bg-accent-50 text-accent-700' : i === at ? 'bg-accent-700 text-white' : 'bg-navy-100 text-muted')}>
          {SHIPMENT_STATE_LABELS[s]}
        </li>
      ))}
    </ol>
  );
}

type Form = Partial<Omit<ShipmentBooking, 'containers'>>
  & Pick<ShipmentBooking, 'mode' | 'freeDaysDemurrage' | 'freeDaysDetention' | 'demurrageRateInr' | 'detentionRateInr'> & { containers: (Omit<ShipmentContainer, 'seal' | 'tareKg'> & { seal: string; tareKg: string })[] };
const blank: Form = {
  mode: 'sea_fcl', freeDaysDemurrage: 0, freeDaysDetention: 0, demurrageRateInr: '0', detentionRateInr: '0', containers: [],
};
const TEXT: [keyof Form, string, string?][] = [
  ['carrier', 'Shipping line or airline'], ['forwarder', 'Forwarder or CHA'], ['bookingNo', 'Booking number'],
  ['vessel', 'Vessel or flight'], ['voyage', 'Voyage'], ['portOfLoading', 'Port of loading'], ['portOfDischarge', 'Port of discharge'],
  ['finalDestination', 'Final destination'], ['blNumber', 'B/L or AWB number'],
];

function BookingForm({ s, onDone }: { s: ShipmentView; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [f, setF] = useState<Form>(() => {
    const b = s.booking;
    return b ? { ...b, containers: b.containers.map((c) => ({ ...c, seal: c.seal ?? '', tareKg: c.tareKg ?? '' })) } : blank;
  });
  const set = (patch: Partial<Form>) => setF({ ...f, ...patch });
  const save = useMutation({
    mutationFn: () => api(`/v1/shipments/${s.id}/booking`, { method: 'PUT', json: { ...f, version: s.version } }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['shipment', s.id] }); onDone(); },
  });
  const str = (k: keyof Form) => (f[k] as string | undefined) ?? '';
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mode" htmlFor="b-mode" required>
          <Select id="b-mode" value={f.mode} onChange={(e) => set({ mode: e.target.value as Form['mode'] })}>
            {SHIPMENT_MODES.map((m) => <option key={m} value={m}>{SHIPMENT_MODE_LABELS[m]}</option>)}
          </Select>
        </Field>
        {TEXT.map(([k, label]) => (
          <Field key={k} label={label} htmlFor={`b-${k}`}><Input id={`b-${k}`} value={str(k)} onChange={(e) => set({ [k]: e.target.value })} /></Field>
        ))}
        <Field label="B/L type" htmlFor="b-bltype">
          <Select id="b-bltype" value={f.blType ?? ''} onChange={(e) => set({ blType: (e.target.value || undefined) as Form['blType'] })}>
            <option value="">Not yet</option><option value="original">Original</option><option value="telex">Telex release</option>
            <option value="seaway">Sea waybill</option><option value="ebl">eB/L</option><option value="awb">Air waybill</option>
          </Select>
        </Field>
        <Field label="ETD" htmlFor="b-etd"><Input id="b-etd" type="date" value={str('etd')} onChange={(e) => set({ etd: e.target.value })} /></Field>
        <Field label="ETA" htmlFor="b-eta"><Input id="b-eta" type="date" value={str('eta')} onChange={(e) => set({ eta: e.target.value })} /></Field>
        {(['docCutoff', 'vgmCutoff', 'gateCutoff'] as const).map((k) => (
          <Field key={k} label={{ docCutoff: 'Documents cut-off', vgmCutoff: 'VGM cut-off', gateCutoff: 'Gate-in cut-off' }[k]} htmlFor={`b-${k}`}>
            <Input id={`b-${k}`} type="datetime-local" value={str(k).slice(0, 16)} onChange={(e) => set({ [k]: e.target.value })} />
          </Field>
        ))}
        <Field label="Free days at port (demurrage)" htmlFor="b-fdd"><Input id="b-fdd" inputMode="numeric" value={f.freeDaysDemurrage} onChange={(e) => set({ freeDaysDemurrage: Number(e.target.value) || 0 })} /></Field>
        <Field label="Free days with container (detention)" htmlFor="b-fdt"><Input id="b-fdt" inputMode="numeric" value={f.freeDaysDetention} onChange={(e) => set({ freeDaysDetention: Number(e.target.value) || 0 })} /></Field>
        <Field label="Demurrage per container per day (INR)" htmlFor="b-dr"><Input id="b-dr" inputMode="decimal" value={f.demurrageRateInr} onChange={(e) => set({ demurrageRateInr: e.target.value })} /></Field>
        <Field label="Detention per container per day (INR)" htmlFor="b-tr"><Input id="b-tr" inputMode="decimal" value={f.detentionRateInr} onChange={(e) => set({ detentionRateInr: e.target.value })} /></Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-muted">Containers</legend>
        {f.containers.map((c, i) => (
          <div key={i} className="mb-2 grid grid-cols-[minmax(0,2fr)_7rem_minmax(0,1fr)_6rem_auto] items-center gap-2">
            <Input aria-label={`Container ${i + 1} number`} placeholder="CSQU3054383" value={c.number} onChange={(e) => set({ containers: f.containers.map((x, j) => (j === i ? { ...x, number: e.target.value } : x)) })} />
            <Select aria-label={`Container ${i + 1} type`} value={c.type} onChange={(e) => set({ containers: f.containers.map((x, j) => (j === i ? { ...x, type: e.target.value as ShipmentContainer['type'] } : x)) })}>
              {['20GP', '40GP', '40HC', '20RF', '40RF', 'other'].map((t) => <option key={t}>{t}</option>)}
            </Select>
            <Input aria-label={`Container ${i + 1} seal`} placeholder="Seal" value={c.seal} onChange={(e) => set({ containers: f.containers.map((x, j) => (j === i ? { ...x, seal: e.target.value } : x)) })} />
            <Input aria-label={`Container ${i + 1} tare kg`} placeholder="Tare kg" inputMode="decimal" value={c.tareKg} onChange={(e) => set({ containers: f.containers.map((x, j) => (j === i ? { ...x, tareKg: e.target.value } : x)) })} />
            <button type="button" className="text-xs text-muted hover:underline" onClick={() => set({ containers: f.containers.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        <button type="button" className="text-[13px] font-medium text-accent-700 hover:underline" onClick={() => set({ containers: [...f.containers, { number: '', type: '20GP', seal: '', tareKg: '' }] })}>Add container</button>
      </fieldset>
      <ErrorNote error={save.error} />
      <div className="flex gap-2"><Button type="submit" variant="primary" busy={save.isPending}>Save booking</Button><Button type="button" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

function Booking({ s, canWrite }: { s: ShipmentView; canWrite: boolean }) {
  const [editing, setEditing] = useState(!s.booking && canWrite);
  const b = s.booking;
  return (
    <Card title="Booking and routing" actions={canWrite && !editing && <Button type="button" onClick={() => setEditing(true)}>{b ? 'Edit booking' : 'Book'}</Button>}>
      {editing ? <BookingForm s={s} onDone={() => setEditing(false)} /> : !b ? <p className="text-[13px] text-muted">Not booked yet.</p> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <DocField label="Mode" value={SHIPMENT_MODE_LABELS[b.mode]} /><DocField label="Line" value={b.carrier ?? '—'} />
            <DocField label="Booking" value={b.bookingNo ?? '—'} /><DocField label="Vessel / voyage" value={[b.vessel, b.voyage].filter(Boolean).join(' / ') || '—'} />
            <DocField label="From" value={b.portOfLoading ?? '—'} /><DocField label="To" value={b.portOfDischarge ?? '—'} />
            <DocField label="ETD" value={b.etd ? fmtDate(b.etd) : '—'} /><DocField label="ETA" value={b.eta ? fmtDate(b.eta) : '—'} />
            <DocField label="B/L" value={b.blNumber ? `${b.blNumber}${b.blType ? ` (${b.blType})` : ''}` : '—'} /><DocField label="Forwarder" value={b.forwarder ?? '—'} />
            <DocField label="Free days" value={`${b.freeDaysDemurrage} port · ${b.freeDaysDetention} container`} />
            <DocField label="Cut-offs" value={[b.docCutoff && `Docs ${b.docCutoff.replace('T', ' ')}`, b.vgmCutoff && `VGM ${b.vgmCutoff.replace('T', ' ')}`, b.gateCutoff && `Gate ${b.gateCutoff.replace('T', ' ')}`].filter(Boolean).join(' · ') || '—'} />
          </div>
          {b.containers.length > 0 && (
            <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
              {b.containers.map((c) => <li key={c.number} className="flex justify-between gap-3 px-3 py-2 font-mono"><span>{c.number} · {c.type}</span><span className="text-muted">{c.seal ? `Seal ${c.seal}` : 'No seal yet'}</span></li>)}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

function Milestones({ s, canWrite }: { s: ShipmentView; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const recorded = new Map(s.milestones.map((m) => [m.kind, m]));
  const next = MILESTONES.find((m) => !recorded.has(m.key))?.key ?? 'closed';
  const [kind, setKind] = useState<MilestoneKey>(next);
  const [on, setOn] = useState(todayIst());
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () => api(`/v1/shipments/${s.id}/milestones`, { method: 'POST', json: { kind, occurredOn: on, note } }),
    onSuccess: async () => { setNote(''); await queryClient.invalidateQueries({ queryKey: ['shipment', s.id] }); },
  });
  return (
    <Card title="Milestones">
      <ol className="relative ml-2 border-l border-line">
        {MILESTONES.map((m) => {
          const r = recorded.get(m.key);
          return (
            <li key={m.key} className="mb-3 ml-4">
              <span className={cx('absolute -left-[5px] mt-1.5 size-2.5 rounded-full', r ? 'bg-accent-600' : 'border border-line bg-white')} aria-hidden />
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
                <span className={r ? 'font-medium' : 'text-muted'}>{m.label}</span>
                {r && <span className="text-xs text-muted">{fmtDate(r.occurredOn)}{r.createdBy ? ` · ${r.createdBy}` : ''}</span>}
              </div>
              {r?.note && <p className="text-xs text-muted">{r.note}</p>}
            </li>
          );
        })}
      </ol>
      {canWrite && (
        <form className="mt-2 grid gap-2 border-t border-line pt-3 sm:grid-cols-[minmax(0,1fr)_10rem]" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="Record" htmlFor="ms-kind">
            <Select id="ms-kind" value={kind} onChange={(e) => setKind(e.target.value as MilestoneKey)}>
              {MILESTONES.map((m) => <option key={m.key} value={m.key}>{m.label}{recorded.has(m.key) ? ' (change date)' : ''}</option>)}
            </Select>
          </Field>
          <Field label="On" htmlFor="ms-on"><Input id="ms-on" type="date" max={todayIst()} value={on} onChange={(e) => setOn(e.target.value)} /></Field>
          <Field label="Note" htmlFor="ms-note" className="sm:col-span-2"><Input id="ms-note" maxLength={240} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <ErrorNote error={save.error} />
          <div><Button type="submit" variant="primary" busy={save.isPending}>Record milestone</Button></div>
        </form>
      )}
    </Card>
  );
}

export default function ShipmentPage() {
  const { id } = useParams<{ id: string }>();
  const { data: me } = useMe();
  const s = useQuery({ queryKey: ['shipment', id], queryFn: () => api<ShipmentView>(`/v1/shipments/${id}`) });
  if (s.isPending) return <Spinner />;
  if (!s.data) return <ErrorNote error={s.error} />;
  const v = s.data;
  const canWrite = !!me?.permissions.includes('shipments.write');
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/shipments" className="hover:underline">Shipments</Link>} title={v.number}
        actions={<Badge tone={STATE_TONE[v.state]}>{SHIPMENT_STATE_LABELS[v.state]}</Badge>}>
        <p className="mt-0.5 text-[13px] text-muted">
          <Link className="ref hover:underline" href={`/sales/enquiries/${v.enquiryId}`}>{v.salesOrderNumber}</Link> · {v.buyerName}
        </p>
      </PageHeader>
      <Progress state={v.state} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4"><Booking key={v.version} s={v} canWrite={canWrite} /></div>
        <div className="min-w-0 space-y-4">
          {v.charges && (
            <Card title="Port charges estimate" actions={v.charges.running && <Badge tone="warn">Still running</Badge>}>
              <div className="grid grid-cols-2 gap-3">
                <DocField label="Demurrage" value={`${v.charges.demurrageDays} days · INR ${fmtAmount(v.charges.demurrageInr)}`} />
                <DocField label="Detention" value={`${v.charges.detentionDays} days · INR ${fmtAmount(v.charges.detentionInr)}`} />
              </div>
              <p className="mt-2 text-xs text-muted">Days beyond free time × containers × the daily rates on the booking. Confirm against the line&apos;s invoice.</p>
            </Card>
          )}
          <Milestones key={v.version} s={v} canWrite={canWrite} />
        </div>
      </div>
    </div>
  );
}
