'use client';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { daysUntil, fmtDate, fmtDateTime } from '@/lib/format';
import { useMe } from '@/lib/providers';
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

const STATUS_TONE: Record<string, 'warn' | 'bad' | 'neutral'> = { warning: 'warn', critical: 'bad', breached: 'bad', running: 'neutral' };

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
  const notes = useQuery({ queryKey: ['notifications'], queryFn: () => api<Notification[]>('/v1/notifications') });
  const doneCount = counts.filter((c) => (c.data?.total ?? 0) > 0).length;
  const hour = new Date().getHours();

  return (
    <>
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${me.data?.user.name.split(' ')[0] ?? ''}`}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Deadlines" className="lg:col-span-2" actions={<span className="text-xs text-muted">Licences, quotes, payments, next steps and tasks</span>}>
          {clocks.isLoading ? <Spinner /> : !clocks.data?.length ? (
            <Empty title="No open deadlines">Add expiry dates to licences and LUTs to track them here.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {clocks.data.map((c) => {
                const d = daysUntil(c.due_at);
                return (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <Badge tone={STATUS_TONE[c.status] ?? 'neutral'} className="w-20 justify-center capitalize">{c.status}</Badge>
                    <Link href={c.subject_type === 'sales.opportunity' ? `/sales/enquiries/${c.subject_id}` : `/masters/${c.subject_type.split('.')[1]}/${c.subject_id}`} className="min-w-0 flex-1 truncate text-[13px] hover:underline">{c.title}</Link>
                    <span className={cx('tnum font-mono text-xs', d <= 7 ? 'text-bad' : d <= 60 ? 'text-warn' : 'text-muted')}>
                      {d < 0 ? `${-d} days overdue` : `${d} days`}
                    </span>
                    <span className="hidden w-28 text-right text-xs text-muted sm:inline">{fmtDate(c.due_at)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title={counts.some((c) => c.isLoading) ? 'Setup' : `Setup · ${doneCount} of ${SETUP.length}`}>
          {counts.some((c) => c.isLoading) ? <Spinner /> : <ul className="space-y-2">
            {SETUP.map((s, i) => {
              const done = (counts[i]?.data?.total ?? 0) > 0;
              return (
                <li key={s.kind} className="flex items-center gap-2 text-[13px]">
                  <span className={cx('flex size-4 items-center justify-center rounded-full border', done ? 'border-teal-600 bg-teal-600 text-white' : 'border-line')} aria-hidden>
                    {done && <Check className="size-3" />}
                  </span>
                  <Link href={done ? `/masters/${s.kind}` : `/masters/${s.kind}/new`} className={cx('hover:underline', done && 'text-muted line-through')}>{s.label}</Link>
                  <span className="sr-only">{done ? 'done' : 'to do'}</span>
                </li>
              );
            })}
          </ul>}
        </Card>
        <MyTasks className="lg:col-span-3" />
        <Card title="Recent notifications" className="lg:col-span-2">
          {!notes.data?.length ? <Empty title="You are all caught up" /> : (
            <ul className="divide-y divide-line">
              {notes.data.slice(0, 8).map((n) => (
                <li key={n.id} className="py-2">
                  <Link href={n.link ?? '#'} className="text-[13px] font-medium hover:underline">{n.title}</Link>
                  <div className="text-xs text-muted">{n.body} · {fmtDateTime(n.created_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Coming in the next stages">
          <p className="text-[13px] text-muted">
            Enquiries, costing, quotes, proforma invoices, orders and the first document pack arrive in Stage 2. The left menu shows when each module lands.
          </p>
        </Card>
      </div>
    </>
  );
}
