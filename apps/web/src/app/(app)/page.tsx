'use client';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { MASTER_KINDS } from '@jahaaz/shared';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { daysUntil, fmtDate, fmtDateTime } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { Donut } from '@/components/charts';
import { ShipmentLane } from '@/components/shipment-lane';
import { NeedsAttention, SalesCharts, SalesHeadline } from '@/components/sales-overview';
import { MyTasks } from '@/components/tasks';
import { Badge, Card, Empty, PageHeader, Spinner, cx } from '@/components/ui';

interface Clock { id: string; title: string; due_at: string; status: string; subject_type: string; subject_id: string; next_action: string | null }
interface Notification { id: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null }

// First-export setup checklist (ExportOS §15 onboarding steps 1–3).
const SETUP = [
  { kind: 'legal_entity', label: 'Company with IEC and PAN' },
  { kind: 'gst_registration', label: 'GST registration' },
  { kind: 'lut', label: 'LUT for this financial year' },
  { kind: 'bank_account', label: 'Bank account with AD code' },
  { kind: 'buyer', label: 'First buyer' },
  { kind: 'product', label: 'First product with ITC-HS code' },
];

// Three urgency groups; four would put amber and orange side by side, which colour-blind readers cannot separate.
const URGENCY = [
  { label: 'On track', color: '#1f4fa8', match: ['running'] },
  { label: 'Due soon', color: '#e8a317', match: ['warning'] },
  { label: 'Urgent or overdue', color: '#b8322a', match: ['critical', 'breached'] },
];

const STATUS_TONE: Record<string, 'warn' | 'bad' | 'neutral'> = { warning: 'warn', critical: 'bad', breached: 'bad', running: 'neutral' };

/** Where a deadline's subject lives in the app; tasks have no page of their own yet. */
function clockLink(subjectType: string, subjectId: string): string | null {
  if (subjectType.startsWith('sales.opportunity')) return `/sales/enquiries/${subjectId}`;
  if (subjectType.startsWith('ord.sales_order')) return '/sales/orders';
  if (subjectType.startsWith('lgx.shipment')) return `/shipments/${subjectId}`;
  if (subjectType.startsWith('ord.purchase_order')) return `/purchasing/${subjectId}`;
  if (subjectType.startsWith('mdm.exporter_licence')) return `/masters/exporter_licence/${subjectId}`;
  const kind = subjectType.split('.')[1];
  return (MASTER_KINDS as readonly string[]).includes(kind ?? '') && subjectType.split('.').length === 2 ? `/masters/${kind}/${subjectId}` : null;
}

export default function HomePage() {
  const me = useMe();
  const counts = useQueries({
    queries: SETUP.map((s) => ({
      queryKey: ['masters', s.kind, 'count'],
      queryFn: () => api<ListResponse<Row>>(`/v1/masters/${s.kind}${qs({ pageSize: 1 })}`),
      retry: false,
    })),
  });
  const clocks = useQuery({ queryKey: ['clocks'], queryFn: () => api<Clock[]>('/v1/clocks') });
  const [showAll, setShowAll] = useState(false);
  const notes = useQuery({ queryKey: ['notifications'], queryFn: () => api<Notification[]>('/v1/notifications') });
  const doneCount = counts.filter((c) => (c.data?.total ?? 0) > 0).length;
  const hour = new Date().getHours();
  const weekDue = clocks.data ? clocks.data.filter((c) => { const d = daysUntil(c.due_at); return d >= 0 && d <= 7; }).length : null;
  const overdue = clocks.data?.filter((c) => daysUntil(c.due_at) < 0).length ?? 0;
  const sales = !!me.data?.permissions.includes('buyers.read') && me.data.permissions.includes('products.read');

  return (
    <>
      <PageHeader
        eyebrow={<span className="font-mono tracking-[0.08em] uppercase">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>}
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${me.data?.user.name.split(' ')[0] ?? ''}`}
        actions={(
          <div className="flex flex-wrap gap-2">
            {me.data?.permissions.includes('buyers.write') && <Link href="/sales/enquiries" className="inline-flex h-8 items-center rounded-md bg-accent-700 px-3 text-[13px] font-medium text-white hover:bg-accent-800">New enquiry</Link>}
            {me.data?.permissions.includes('finance.write') && <Link href="/finance" className="inline-flex h-8 items-center rounded-md border border-line bg-white px-3 text-[13px] font-medium hover:bg-paper">Record a payment</Link>}
          </div>
        )}>
        {weekDue !== null && (
          <p className="mt-1 text-[13px] text-muted">
            {weekDue === 0 ? 'Nothing falls due in the next 7 days.' : <><b className="font-semibold text-ink">{weekDue} {weekDue === 1 ? 'deadline' : 'deadlines'}</b> in the next 7 days{overdue ? <>, <b className="font-semibold text-bad">{overdue} overdue</b></> : ''}.</>}
          </p>
        )}
      </PageHeader>
      {sales && <SalesHeadline className="mb-4" />}
      {me.data?.permissions.includes('shipments.read') && <div className="mb-4"><ShipmentLane /></div>}
      <div className="mb-4 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {sales && <SalesCharts />}
        <Card title="Deadlines by urgency">
          {clocks.isLoading ? <Spinner /> : (
            <Donut unit="deadlines" empty="No open deadlines. Add expiry dates to licences and LUTs to track them."
              slices={URGENCY.map((u) => ({ label: u.label, color: u.color, value: clocks.data?.filter((c) => u.match.includes(c.status)).length ?? 0 }))} />
          )}
        </Card>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {sales && <NeedsAttention />}
        <Card title="Deadlines" actions={<span className="text-xs text-muted">Licences, quotes, payments, next steps and tasks</span>}>
          {clocks.isLoading ? <Spinner /> : !clocks.data?.length ? (
            <Empty title="No open deadlines">Add expiry dates to licences and LUTs to track them here.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {(showAll ? clocks.data : clocks.data.slice(0, 8)).map((c) => {
                const d = daysUntil(c.due_at);
                const href = clockLink(c.subject_type, c.subject_id);
                return (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <Badge tone={STATUS_TONE[c.status] ?? 'neutral'} className="w-20 justify-center capitalize">{c.status}</Badge>
                    {href ? <Link href={href} className="min-w-0 flex-1 truncate text-[13px] hover:underline">{c.title}</Link>
                      : <span className="min-w-0 flex-1 truncate text-[13px]">{c.title}</span>}
                    <span className={cx('tnum font-mono text-xs', d <= 7 ? 'text-bad' : d <= 60 ? 'text-warn' : 'text-muted')}>
                      {d < 0 ? `${-d} days overdue` : `${d} days`}
                    </span>
                    <span className="hidden w-28 text-right text-xs text-muted sm:inline">{fmtDate(c.due_at)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {(clocks.data?.length ?? 0) > 8 && (
            <button type="button" className="mt-2 text-[13px] font-medium text-accent-700 hover:underline" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show the 8 most urgent' : `Show all ${clocks.data!.length}`}
            </button>
          )}
        </Card>
        </div>
        <div className="min-w-0 space-y-4">
          {/* Setup checklist only while something is missing; once complete it gets out of the way. */}
        {(counts.some((c) => c.isLoading) || doneCount < SETUP.length) && (
          <Card title={counts.some((c) => c.isLoading) ? 'Setup' : `Setup · ${doneCount} of ${SETUP.length}`}>
          {counts.some((c) => c.isLoading) ? <Spinner /> : <ul className="space-y-2">
            {SETUP.map((s, i) => {
              const done = (counts[i]?.data?.total ?? 0) > 0;
              return (
                <li key={s.kind} className="flex items-center gap-2 text-[13px]">
                  <span className={cx('flex size-4 items-center justify-center rounded-full border', done ? 'border-accent-600 bg-accent-600 text-white' : 'border-line')} aria-hidden>
                    {done && <Check className="size-3" />}
                  </span>
                  <Link href={done ? `/masters/${s.kind}` : `/masters/${s.kind}/new`} className={cx('hover:underline', done && 'text-muted line-through')}>{s.label}</Link>
                  <span className="sr-only">{done ? 'done' : 'to do'}</span>
                </li>
              );
            })}
          </ul>}
        </Card>
        )}
          <MyTasks />
        <Card title="Recent notifications">
          {!notes.data?.length ? <Empty title="You are all caught up" /> : (
            <ul className="divide-y divide-line">
              {notes.data.slice(0, 5).map((n) => (
                <li key={n.id} className="py-2">
                  <Link href={n.link ?? '#'} className="text-[13px] font-medium hover:underline">{n.title}</Link>
                  <div className="text-xs text-muted">{n.body} · {fmtDateTime(n.created_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        </div>
      </div>
    </>
  );
}
