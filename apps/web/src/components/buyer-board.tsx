'use client';
import { useQuery } from '@tanstack/react-query';
import { Building2, CreditCard, FileText, Globe2, LayoutGrid, List, MapPin, Search, ShieldAlert, ShieldCheck, Ship } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { MasterSpec } from '@jahaaz/shared';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { useCan } from '@/lib/providers';
import { fmtAmount } from '@/lib/format';
import { MasterTable } from './data-table';
import { ErrorNote, Spinner, cx } from './ui';

const RISK: Record<string, string> = {
  Low: 'bg-ok-50 text-ok ring-ok/20',
  Medium: 'bg-warn-50 text-warn ring-warn/20',
  High: 'bg-bad-50 text-bad ring-bad/20',
};
const SCREEN: Record<string, { cls: string; icon: typeof ShieldCheck }> = {
  Clear: { cls: 'text-ok', icon: ShieldCheck },
  Review: { cls: 'text-warn', icon: ShieldAlert },
  Blocked: { cls: 'text-bad', icon: ShieldAlert },
  'Not screened': { cls: 'text-muted', icon: ShieldAlert },
};
// Monogram tints, picked by a hash of the name so a buyer keeps its colour.
const TINTS = ['from-accent-600 to-accent-800', 'from-navy-700 to-navy-950', 'from-[#3b6ea8] to-navy-800', 'from-[#0f8f74] to-accent-800', 'from-[#6a5acd] to-navy-800', 'from-warn to-[#7a4f12]'];
const tint = (s: string) => TINTS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % TINTS.length];
const initials = (s: string) => s.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const str = (v: unknown) => (v == null ? '' : String(v));

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/5 px-4 py-3 backdrop-blur">
      <p className="text-[10px] tracking-[0.12em] text-navy-300 uppercase">{label}</p>
      <p className="tnum mt-1 font-display text-2xl font-semibold text-white">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-navy-300">{hint}</p>}
    </div>
  );
}

function BuyerCard({ b }: { b: Row }) {
  const name = str(b.legal_name);
  const country = b._refs?.country_id ?? '';
  const currency = b._refs?.default_currency_id ?? '';
  const screen = SCREEN[str(b.screening_status)] ?? SCREEN['Not screened']!;
  const ScreenIcon = screen.icon;
  const tags = (b.tags as string[] | null) ?? [];
  return (
    <Link href={`/masters/buyer/${b.id}`}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(16,36,58,0.04)] transition hover:-translate-y-0.5 hover:border-accent-600/40 hover:shadow-[0_12px_32px_-12px_rgba(16,36,58,0.25)]">
      <div className={cx('h-1 w-full bg-gradient-to-r', tint(name))} />
      <div className="flex items-start gap-3 p-4 pb-3">
        <div className={cx('grid size-11 shrink-0 place-items-center rounded-lg bg-gradient-to-br font-display text-sm font-semibold text-white shadow-inner', tint(name))}>
          {initials(name) || <Building2 className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-display text-[15px] leading-snug font-semibold group-hover:text-accent-700" title={name}>{name}</h3>
          {b.trade_name ? <p className="truncate text-xs text-muted">t/a {str(b.trade_name)}</p> : null}
          <p className="mt-1 flex items-center gap-1 text-xs text-muted"><MapPin className="size-3" aria-hidden />{[b.city, country].filter(Boolean).join(', ') || '—'}</p>
        </div>
        <span className={cx('rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ring-1', RISK[str(b.risk_rating)] ?? 'bg-paper text-muted ring-line')}>
          {str(b.risk_rating) || '—'} risk
        </span>
      </div>

      <dl className="mx-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-xs">
        {[
          ['Credit limit', b.credit_limit ? <span className="tnum font-mono">{currency} {fmtAmount(b.credit_limit, 0)}</span> : '—', CreditCard],
          ['Incoterm', b._refs?.default_incoterm_id ?? '—', Ship],
          ['Payment', str(b.payment_terms) || '—', FileText],
          ['Currency', currency || '—', Globe2],
        ].map(([label, value, Icon]) => {
          const I = Icon as typeof Ship;
          return (
            <div key={label as string} className="min-w-0 bg-white px-3 py-2">
              <dt className="flex items-center gap-1 text-[10px] tracking-[0.08em] text-muted uppercase"><I className="size-3" aria-hidden />{label as string}</dt>
              <dd className="mt-0.5 truncate font-medium" title={typeof value === 'string' ? value : undefined}>{value as React.ReactNode}</dd>
            </div>
          );
        })}
      </dl>

      {b.doc_requirements ? (
        <p className="mx-4 mt-3 line-clamp-2 rounded-md bg-paper px-3 py-2 text-[11.5px] leading-relaxed text-muted">
          <span className="font-semibold text-ink">Docs: </span>{str(b.doc_requirements)}
        </p>
      ) : null}

      <div className="mt-auto flex items-center gap-2 px-4 pt-3 pb-4">
        <span className={cx('flex items-center gap-1 text-[11px] font-medium', screen.cls)}><ScreenIcon className="size-3.5" aria-hidden />{str(b.screening_status) || 'Not screened'}</span>
        <div className="ml-auto flex max-w-[60%] flex-wrap justify-end gap-1">
          {tags.slice(0, 3).map((t) => <span key={t} className="rounded-full bg-accent-50 px-2 py-0.5 text-[10px] font-medium text-accent-800">{t}</span>)}
          {tags.length > 3 && <span className="text-[10px] text-muted">+{tags.length - 3}</span>}
        </div>
      </div>
    </Link>
  );
}

/** Buyer portfolio: summary band, filters and rich cards, with the standard table one click away. */
export function BuyerBoard({ spec }: { spec: MasterSpec }) {
  const can = useCan();
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [q, setQ] = useState('');
  const [risk, setRisk] = useState('');
  const [screening, setScreening] = useState('');
  // ponytail: loads up to 200 buyers and filters client-side; switch to server paging if a tenant outgrows that.
  const list = useQuery({
    queryKey: ['masters', 'buyer', 'board'],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/buyer${qs({ pageSize: 200 })}`),
    enabled: view === 'cards',
  });
  const rows = list.data?.rows ?? [];

  const stats = useMemo(() => {
    const countries = new Set(rows.map((r) => r._refs?.country_id).filter(Boolean));
    const credit = new Map<string, number>();
    for (const r of rows) if (r.credit_limit) {
      const c = r._refs?.default_currency_id ?? '—';
      credit.set(c, (credit.get(c) ?? 0) + Number(r.credit_limit));
    }
    const top = [...credit.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      countries: countries.size,
      clear: rows.filter((r) => r.screening_status === 'Clear').length,
      attention: rows.filter((r) => r.risk_rating === 'High' || r.screening_status === 'Review' || r.screening_status === 'Blocked').length,
      credit: top ? `${top[0]} ${fmtAmount(top[1].toFixed(2), 0)}` : '—',
      creditHint: credit.size > 1 ? `+ ${credit.size - 1} more currenc${credit.size > 2 ? 'ies' : 'y'}` : 'total credit extended',
    };
  }, [rows]);

  const shown = rows.filter((r) => {
    const hay = [r.legal_name, r.trade_name, r.city, r._refs?.country_id, ...((r.tags as string[]) ?? [])].join(' ').toLowerCase();
    return (!q || hay.includes(q.toLowerCase())) && (!risk || r.risk_rating === risk) && (!screening || r.screening_status === screening);
  });

  const toggle = (
    <div className="inline-flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="View">
      {([['cards', LayoutGrid, 'Cards'], ['table', List, 'Table']] as const).map(([v, Icon, label]) => (
        <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
          className={cx('flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium', view === v ? 'bg-navy-900 text-white' : 'text-muted hover:text-ink')}>
          <Icon className="size-3.5" aria-hidden />{label}
        </button>
      ))}
    </div>
  );

  if (view === 'table') return <div className="space-y-3"><div className="flex justify-end">{toggle}</div><MasterTable spec={spec} /></div>;

  return (
    <div className="space-y-5">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-navy-950 via-navy-900 to-accent-800 p-5 sm:p-6">
        <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-accent-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 size-64 rounded-full bg-hi-400/10 blur-3xl" />
        <div className="relative">
          <p className="text-[11px] tracking-[0.14em] text-accent-50/70 uppercase">Buyer portfolio</p>
          <h2 className="mt-1 max-w-xl font-display text-xl font-semibold text-white sm:text-2xl">Every overseas customer, with terms, credit and compliance at a glance.</h2>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Active buyers" value={list.isPending ? '…' : rows.length} hint={`across ${stats.countries} countr${stats.countries === 1 ? 'y' : 'ies'}`} />
            <Stat label="Credit extended" value={<span className="text-xl">{stats.credit}</span>} hint={stats.creditHint} />
            <Stat label="Screened clear" value={stats.clear} hint={`${rows.length - stats.clear} pending or flagged`} />
            <Stat label="Needs attention" value={stats.attention} hint="high risk or under review" />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, city, country, tag"
            aria-label="Search buyers" className="h-9 w-72 rounded-lg border border-line bg-white pr-3 pl-8 text-[13px] focus:border-accent-600 focus:outline-none" />
        </label>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by risk">
          {['', 'Low', 'Medium', 'High'].map((r) => (
            <button key={r || 'all'} type="button" onClick={() => setRisk(r)} aria-pressed={risk === r}
              className={cx('h-8 rounded-full border px-3 text-xs font-medium transition', risk === r ? 'border-accent-700 bg-accent-700 text-white' : 'border-line bg-white text-muted hover:text-ink')}>
              {r ? `${r} risk` : 'All risk'}
            </button>
          ))}
        </div>
        <select value={screening} onChange={(e) => setScreening(e.target.value)} aria-label="Filter by screening"
          className="h-8 rounded-full border border-line bg-white px-3 text-xs text-muted">
          <option value="">Any screening</option>
          {['Clear', 'Review', 'Blocked', 'Not screened'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <div className="ml-auto">{toggle}</div>
      </div>

      {list.isPending ? <Spinner label="Loading buyers" /> : list.error ? <ErrorNote error={list.error} /> : !shown.length ? (
        <div className="rounded-xl border border-dashed border-line bg-white px-6 py-14 text-center">
          <Building2 className="mx-auto size-8 text-navy-300" aria-hidden />
          <p className="mt-2 text-sm font-medium">{rows.length ? 'No buyers match these filters' : 'No buyers yet'}</p>
          <p className="mt-1 text-[13px] text-muted">{rows.length ? 'Clear a filter to see more.' : 'Add your first overseas customer to start quoting.'}</p>
          {!rows.length && can('buyers.write') && <Link className="mt-3 inline-block text-[13px] font-medium text-accent-700 hover:underline" href="/masters/buyer/new">Add the first buyer</Link>}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{shown.map((b) => <BuyerCard key={b.id} b={b} />)}</div>
      )}
    </div>
  );
}
