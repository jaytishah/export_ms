'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Dec, type RealisationRow, type SalesOverview as Overview } from '@jahaaz/shared';
import { useMe } from '@/lib/providers';
import { BarList, Donut, SERIES, foldSlices } from '@/components/charts';
import { Card, ErrorNote, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount } from '@/lib/format';

const useOverview = () => useQuery({ queryKey: ['sales-overview'], queryFn: () => api<Overview>('/v1/sales/overview') });

function Kpi({ label, value, sub, href }: { label: string; value: string; sub?: string; href: string }) {
  return (
    <Link href={href} className="group min-w-0 rounded-lg px-4 py-3 transition-colors hover:bg-white/5">
      <span className="block text-[11px] font-medium tracking-[0.06em] text-navy-300 uppercase">{label}</span>
      <span className="tnum mt-1 block truncate text-2xl font-semibold text-white">{value}</span>
      {sub && <span className="block truncate text-xs text-navy-300 group-hover:text-hi-400">{sub}</span>}
    </Link>
  );
}

/** Home headline band: open and weighted pipeline, open deals and win rate. */
export function SalesHeadline({ className }: { className?: string }) {
  const data = useOverview();
  const d = data.data;
  const lead = d?.pipeline[0];
  const count = (o: string) => d?.stages.filter((s) => s.outcome === o).reduce((n, s) => n + s.deals, 0) ?? 0;
  const won = count('won'), lost = count('lost');
  const { data: me } = useMe();
  const fin = useQuery({ queryKey: ['finance', 'realisation'], queryFn: () => api<RealisationRow[]>('/v1/finance/realisation'), enabled: !!me?.permissions.includes('finance.read') });
  const owed = (() => {
    const rows = (fin.data ?? []).filter((r) => r.status !== 'not_shipped' && new Dec(r.outstandingFc).gt(0));
    if (!rows.length) return null;
    const cur = rows[0]!.currency;
    const total = rows.filter((r) => r.currency === cur).reduce((n, r) => n.plus(r.outstandingFc), new Dec(0));
    const late = rows.filter((r) => r.status === 'overdue').length;
    return { value: `${cur} ${fmtAmount(total.toFixed(2), 0)}`, sub: late ? `${late} past the FEMA deadline` : `${rows.length} shipments awaiting payment` };
  })();
  return (
    <section className={`overflow-hidden rounded-xl bg-gradient-to-br from-navy-950 via-navy-900 to-accent-800 p-2 shadow-sm ${className ?? ''}`}>
      {data.isPending ? <div className="p-4"><Spinner label="Loading sales overview" /></div> : !d ? <div className="bg-white p-4"><ErrorNote error={data.error} /></div> : (
        <div className="grid grid-cols-2 divide-white/10 lg:grid-cols-4 lg:divide-x">
          <Kpi label="Open pipeline" href="/sales/pipeline" value={lead ? `${lead.currency} ${fmtAmount(lead.open, 0)}` : '—'}
            sub={d.pipeline.length > 1 ? `+ ${d.pipeline.slice(1).map((p) => `${p.currency} ${fmtAmount(p.open, 0)}`).join(', ')}` : 'Across all open deals'} />
          <Kpi label="Weighted forecast" href="/sales/pipeline" value={lead ? `${lead.currency} ${fmtAmount(lead.weighted, 0)}` : '—'}
            sub="Value × stage probability" />
          <Kpi label="Open deals" href="/sales/enquiries" value={String(count('open'))} sub={`${won} won · ${lost} lost`} />
          {owed ? <Kpi label="Owed by buyers" href="/finance" value={owed.value} sub={owed.sub} /> : (
            <Kpi label="Win rate" href="/sales/pipeline" value={won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : '—'}
              sub={won + lost ? `Of ${won + lost} closed deals` : 'No closed deals yet'} />
          )}
        </div>
      )}
    </section>
  );
}

const QUOTE_LABELS = { draft: 'Awaiting approval', approved: 'Approved', sent: 'Sent to buyer', accepted: 'Accepted' } as const;

/** Two part-to-whole donuts: where deals sit on the board, and where quotes sit in approval. */
export function SalesCharts() {
  const d = useOverview().data;
  if (!d) return null;
  return (
    <>
      <Card title="Deals by stage">
        <Donut unit="deals" empty="No deals yet. Add an enquiry to start the board."
          slices={foldSlices(d.stages.map((s) => ({ label: s.name, value: s.deals, href: '/sales/pipeline' })))} />
      </Card>
      <Card title="Quotes by status">
        <Donut unit="quotes" empty="No quotes yet. Price an enquiry to create one."
          slices={(Object.keys(QUOTE_LABELS) as (keyof typeof QUOTE_LABELS)[]).map((k, i) => (
            { label: QUOTE_LABELS[k], value: d.quoteStatus[k], color: SERIES[i]!, href: '/sales/quotations' }))} />
      </Card>
    </>
  );
}

/** The quote and order counts that need someone's attention, as bars on one scale. */
export function NeedsAttention({ className }: { className?: string }) {
  const d = useOverview().data;
  if (!d) return null;
  return (
    <Card title="Needs attention" className={className} actions={<span className="text-xs text-muted">Amber means act now</span>}>
      <BarList rows={[
        { label: 'Quotes expiring in 7 days', value: d.quotes.expiringSoon, href: '/sales/quotations', alert: true },
        { label: 'Documents out of date', value: d.orders.documentsStale, href: '/sales/orders', alert: true },
        { label: 'Orders without terms', value: d.orders.termsMissing, href: '/sales/orders', alert: true },
        { label: 'Quotes awaiting approval', value: d.quotes.awaitingApproval, href: '/sales/quotations' },
        { label: 'Documents not issued', value: d.orders.documentsNotIssued, href: '/sales/orders' },
        { label: 'Orders without payment plan', value: d.orders.noPaymentPlan, href: '/sales/orders' },
        { label: 'Amendments pending', value: d.orders.amendmentsPending, href: '/sales/orders' },
        { label: 'Expired quotes', value: d.quotes.expired, href: '/sales/quotations' },
      ]} />
    </Card>
  );
}
