'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, MapPin, Phone, Ticket, Video, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { localTime, type AppointmentView, type Person, type TargetProgress } from '@jahaaz/shared';
import { Badge, Button, Card, Dialog, ErrorNote, Field, Input, PageHeader, Select, Spinner, cx } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtAmount } from '@/lib/format';
import { useMe } from '@/lib/providers';

const KIND: Record<AppointmentView['kind'], { label: string; icon: LucideIcon }> = {
  call: { label: 'Call', icon: Phone }, video: { label: 'Video call', icon: Video }, visit: { label: 'Visit', icon: MapPin }, trade_fair: { label: 'Trade fair', icon: Ticket },
};
const ZONES = ['Asia/Dubai', 'Asia/Riyadh', 'Asia/Qatar', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'Australia/Sydney', 'Africa/Nairobi', 'Africa/Lagos', 'Asia/Singapore', 'Asia/Kolkata'];
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });

function Book({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [f, setF] = useState({ title: '', withName: '', date: tomorrow, time: '15:00', minutes: '30', timeZone: 'Asia/Dubai', kind: 'video', meetingLink: '', notes: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  // The time is entered in India time; stored as UTC.
  const startsAt = new Date(`${f.date}T${f.time}:00+05:30`);
  const save = useMutation({
    mutationFn: () => api('/v1/appointments', { method: 'POST', json: {
      title: f.title, withName: f.withName, startsAt: startsAt.toISOString(), minutes: Number(f.minutes), timeZone: f.timeZone, kind: f.kind, meetingLink: f.meetingLink, notes: f.notes || undefined,
    } }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['appointments'] }); onDone(); },
  });
  const valid = !Number.isNaN(startsAt.getTime());
  return (
    <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="What about" htmlFor="b-title" required className="col-span-2"><Input id="b-title" placeholder="e.g. Price discussion for 2 × 40HC" value={f.title} onChange={set('title')} /></Field>
      <Field label="With" htmlFor="b-with" required><Input id="b-with" placeholder="Buyer or lead name" value={f.withName} onChange={set('withName')} /></Field>
      <Field label="Type" htmlFor="b-kind"><Select id="b-kind" value={f.kind} onChange={set('kind')}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
      <Field label="Date (India)" htmlFor="b-date"><Input id="b-date" type="date" value={f.date} onChange={set('date')} /></Field>
      <Field label="Time (India)" htmlFor="b-time"><Input id="b-time" type="time" value={f.time} onChange={set('time')} /></Field>
      <Field label="Their time zone" htmlFor="b-tz"><Select id="b-tz" value={f.timeZone} onChange={set('timeZone')}>{ZONES.map((z) => <option key={z}>{z}</option>)}</Select></Field>
      <Field label="Length (minutes)" htmlFor="b-min"><Input id="b-min" inputMode="numeric" value={f.minutes} onChange={set('minutes')} /></Field>
      <Field label="Meeting link" htmlFor="b-link" className="col-span-2" help="Google Meet, Zoom or Teams link"><Input id="b-link" value={f.meetingLink} onChange={set('meetingLink')} /></Field>
      {valid && <p className="col-span-2 rounded-md bg-paper px-3 py-2 text-[13px]">For them: <b>{localTime(startsAt.toISOString(), f.timeZone)}</b> ({f.timeZone.split('/')[1]?.replace('_', ' ')})</p>}
      <div className="col-span-2"><ErrorNote error={save.error} /></div>
      <div className="col-span-2"><Button type="submit" variant="primary" busy={save.isPending}>Book</Button></div>
    </form>
  );
}

function Agenda({ canWrite }: { canWrite: boolean }) {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['appointments'], queryFn: () => api<AppointmentView[]>(`/v1/appointments${qs({ days: 30 })}`) });
  const [closing, setClosing] = useState<string | null>(null);
  const [outcome, setOutcome] = useState('');
  const update = useMutation({
    mutationFn: (b: { id: string; status: string; outcome?: string }) => api(`/v1/appointments/${b.id}`, { method: 'PATCH', json: b }),
    onSuccess: async () => { setClosing(null); setOutcome(''); await queryClient.invalidateQueries({ queryKey: ['appointments'] }); },
  });
  if (list.isPending) return <Spinner />;
  if (!list.data?.length) return <Card><p className="py-8 text-center text-[13px] text-muted">No meetings in the next 30 days. Book one with a buyer or lead.</p></Card>;
  const days = new Map<string, AppointmentView[]>();
  for (const a of list.data) days.set(dayKey(a.startsAt), [...(days.get(dayKey(a.startsAt)) ?? []), a]);
  return (
    <div className="space-y-4">
      {[...days.entries()].map(([day, items]) => (
        <section key={day}>
          <h2 className="mb-1.5 font-mono text-[11px] tracking-[0.08em] text-muted uppercase">{day}</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-white">
            {items.map((a) => {
              const Icon = KIND[a.kind].icon;
              return (
                <li key={a.id} className={cx('grid gap-3 px-4 py-3 sm:grid-cols-[7rem_minmax(0,1fr)_auto]', a.status === 'cancelled' && 'opacity-50')}>
                  <div>
                    <p className="tnum font-semibold">{new Date(a.startsAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}</p>
                    <p className="text-xs text-muted">{a.minutes} min · IST</p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 font-medium"><Icon className="size-3.5 text-accent-700" aria-hidden />{a.title}</p>
                    <p className="text-[13px] text-muted">With {a.withName} · their time <span className="text-ink">{localTime(a.startsAt, a.timeZone)}</span> ({a.timeZone.split('/')[1]?.replace('_', ' ')})</p>
                    {a.outcome && <p className="mt-1 text-[13px]"><span className="text-muted">Outcome: </span>{a.outcome}</p>}
                    {closing === a.id && (
                      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); update.mutate({ id: a.id, status: 'done', outcome }); }}>
                        <Input aria-label="Outcome" placeholder="What was agreed?" value={outcome} onChange={(e) => setOutcome(e.target.value)} />
                        <Button type="submit" variant="primary" busy={update.isPending}>Save</Button>
                      </form>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start gap-2 sm:justify-end">
                    {a.status !== 'scheduled' ? <Badge tone={a.status === 'done' ? 'ok' : 'warn'}>{a.status === 'done' ? 'Done' : 'Cancelled'}</Badge> : <>
                      {a.meetingLink && <a href={a.meetingLink} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center rounded-md bg-accent-700 px-2.5 text-xs font-medium text-white hover:bg-accent-800">Join</a>}
                      {canWrite && <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => setClosing(a.id)}>Mark done</button>}
                      {canWrite && <button type="button" className="text-xs text-muted hover:underline" onClick={() => update.mutate({ id: a.id, status: 'cancelled' })}>Cancel</button>}
                    </>}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <ErrorNote error={update.error} />
    </div>
  );
}

function Targets({ canSet }: { canSet: boolean }) {
  const queryClient = useQueryClient();
  const month = new Date().toISOString().slice(0, 7);
  const list = useQuery({ queryKey: ['targets', month], queryFn: () => api<TargetProgress[]>(`/v1/targets${qs({ month })}`) });
  const people = useQuery({ queryKey: ['people'], queryFn: () => api<Person[]>('/v1/people'), enabled: canSet });
  const [f, setF] = useState({ userId: '', orderValue: '', qualifiedLeads: '10' });
  const save = useMutation({
    mutationFn: () => api('/v1/targets', { method: 'POST', json: { userId: f.userId, month, currency: 'USD', orderValue: f.orderValue, qualifiedLeads: Number(f.qualifiedLeads) || 0 } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['targets'] }),
  });
  const ranked = [...(list.data ?? [])].sort((a, b) => b.pct - a.pct);
  return (
    <Card title={`Targets · ${new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}`}>
      {list.isPending ? <Spinner /> : !ranked.length ? <p className="text-[13px] text-muted">No targets set for this month.</p> : (
        <ol className="space-y-3">
          {ranked.map((t, i) => (
            <li key={t.id} className="text-[13px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium"><span className="tnum mr-1.5 text-muted">{i + 1}</span>{t.name}</span>
                <span className="tnum font-semibold">{t.pct}%</span>
              </div>
              <span className="mt-1 block h-2 overflow-hidden rounded-full bg-navy-100">
                <span className={cx('block h-full rounded-full', t.pct >= 100 ? 'bg-ok' : 'bg-accent-600')} style={{ width: `${Math.min(100, t.pct)}%` }} />
              </span>
              <p className="mt-0.5 text-xs text-muted">{t.currency} {fmtAmount(t.wonValue, 0)} won of {fmtAmount(t.orderValue, 0)} · {t.qualifiedDone}/{t.qualifiedLeads} qualified leads</p>
            </li>
          ))}
        </ol>
      )}
      {canSet && (
        <form className="mt-4 grid grid-cols-[minmax(0,1fr)_7rem] gap-2 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Select aria-label="Person" value={f.userId} onChange={(e) => setF({ ...f, userId: e.target.value })} required>
            <option value="">Set a target for…</option>{people.data?.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
          </Select>
          <Input aria-label="Order value in USD" placeholder="USD" inputMode="decimal" value={f.orderValue} onChange={(e) => setF({ ...f, orderValue: e.target.value })} />
          <Input aria-label="Qualified leads" placeholder="Qualified leads" inputMode="numeric" value={f.qualifiedLeads} onChange={(e) => setF({ ...f, qualifiedLeads: e.target.value })} />
          <Button type="submit" busy={save.isPending}>Save target</Button>
          <div className="col-span-2"><ErrorNote error={save.error} /></div>
        </form>
      )}
    </Card>
  );
}

export default function CalendarPage() {
  const { data: me } = useMe();
  const [booking, setBooking] = useState(false);
  const allowed = !!me?.permissions.includes('leads.read');
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view the calendar.')} />;
  const canWrite = !!me?.permissions.includes('leads.write');
  return (
    <div className="space-y-4">
      <PageHeader title="Calendar" actions={canWrite && <Button type="button" variant="primary" onClick={() => setBooking(true)}><CalendarPlus className="size-3.5" aria-hidden />Book a meeting</Button>}>
        <p className="mt-0.5 text-[13px] text-muted">Buyer calls and visits in your time and theirs, and how each salesperson is tracking this month.</p>
      </PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Agenda canWrite={canWrite} />
        <Targets canSet={!!me?.permissions.includes('sales.approve')} />
      </div>
      <Dialog open={booking} onOpenChange={setBooking} title="Book a meeting"><Book onDone={() => setBooking(false)} /></Dialog>
    </div>
  );
}
