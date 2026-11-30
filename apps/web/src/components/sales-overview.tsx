'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { SalesOverview as Overview } from '@jahaaz/shared';
import { Card, ErrorNote, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount } from '@/lib/format';

function Stat({ label, value, href, alert }: { label: string; value: number; href: string; alert?: boolean }) {
  return (
    <Link href={href} className="rounded-md border border-line px-3 py-2 hover:bg-paper">
      <span className="block text-xs text-muted">{label}</span>
      <span className={`tnum text-lg font-semibold ${alert && value > 0 ? 'text-warn' : ''}`}>{value}</span>
    </Link>
  );
}

/** Home: weighted open pipeline and the quote and order counts that need someone's attention. */
export function SalesOverview({ className }: { className?: string }) {
  const data = useQuery({ queryKey: ['sales-overview'], queryFn: () => api<Overview>('/v1/sales/overview') });
  return (
    <Card title="Sales overview" className={className}>
      {data.isPending ? <Spinner label="Loading sales overview" /> : !data.data ? <ErrorNote error={data.error} /> : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
            {data.data.pipeline.length ? data.data.pipeline.map((p) => (
              <Link key={p.currency} href="/sales/pipeline" className="hover:underline">
                <span className="text-muted">Open pipeline </span><span className="tnum font-medium">{p.currency} {fmtAmount(p.open)}</span>
                <span className="text-muted"> · weighted {fmtAmount(p.weighted)}</span>
              </Link>
            )) : <span className="text-muted">No open deals with a value yet.</span>}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Quotes awaiting approval" value={data.data.quotes.awaitingApproval} href="/sales/quotations" />
            <Stat label="Quotes expiring in 7 days" value={data.data.quotes.expiringSoon} href="/sales/quotations" alert />
            <Stat label="Orders without terms" value={data.data.orders.termsMissing} href="/sales/orders" alert />
            <Stat label="Documents out of date" value={data.data.orders.documentsStale} href="/sales/orders" alert />
            <Stat label="Documents not issued" value={data.data.orders.documentsNotIssued} href="/sales/orders" />
            <Stat label="Orders without payment plan" value={data.data.orders.noPaymentPlan} href="/sales/orders" />
            <Stat label="Amendments pending" value={data.data.orders.amendmentsPending} href="/sales/orders" />
            <Stat label="Expired quotes" value={data.data.quotes.expired} href="/sales/quotations" />
          </div>
        </div>
      )}
    </Card>
  );
}
