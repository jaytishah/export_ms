'use client';

import Link from 'next/link';
import type { OrderListRow, QuoteListRow, QuoteStatus } from '@jahaaz/shared';
import type { Column } from '@/components/register';
import { Badge } from '@/components/ui';
import { daysUntil, fmtAmount, fmtDate } from '@/lib/format';

const documentBadge = {
  not_issued: <Badge>Not issued</Badge>,
  current: <Badge tone="ok">Issued</Badge>,
  stale: <Badge tone="warn">Out of date</Badge>,
} as const;

export const orderColumns: Column<OrderListRow>[] = [
  { header: 'Order', cell: (row) => (
    <>
      <Link className="ref font-medium text-accent-700 hover:underline" href={`/sales/enquiries/${row.enquiryId}`}>{row.number}</Link>
      <p className="text-xs text-muted">{row.proformaNumber}{row.buyerPo ? ` · PO ${row.buyerPo}` : ''}</p>
    </>
  ) },
  { header: 'Buyer', cell: (row) => row.buyerName },
  { header: 'Value', numeric: true, cell: (row) => `${row.currency} ${fmtAmount(row.total)}` },
  { header: 'Readiness', cell: (row) => (
    <div className="flex flex-wrap gap-1">
      {row.amendmentPending && <Badge tone="warn">Amendment pending</Badge>}
      {!row.termsSet && <Badge>Terms missing</Badge>}
      {row.milestones === 0 && <Badge>No payment plan</Badge>}
      {!row.amendmentPending && row.termsSet && row.milestones > 0 && <span className="text-xs text-muted">Ready</span>}
    </div>
  ) },
  { header: 'Documents', cell: (row) => documentBadge[row.documents] },
  { header: 'Confirmed', cell: (row) => fmtDate(row.createdAt) },
];

const tone: Record<QuoteStatus, 'neutral' | 'accent' | 'ok'> = { draft: 'neutral', approved: 'accent', sent: 'accent', accepted: 'ok' };
const label: Record<QuoteStatus, string> = { draft: 'Draft', approved: 'Approved', sent: 'Sent', accepted: 'Accepted' };

export const quoteColumns: Column<QuoteListRow>[] = [
  { header: 'Quotation', cell: (row) => (
    <>
      <Link className="ref font-medium text-accent-700 hover:underline" href={`/sales/enquiries/${row.enquiryId}`}>{row.number}</Link>
      <p className="text-xs text-muted">Rev {row.revision} · {row.enquiryTitle}</p>
    </>
  ) },
  { header: 'Buyer', cell: (row) => row.buyerName },
  { header: 'Value', numeric: true, cell: (row) => `${row.currency} ${fmtAmount(row.total)}` },
  { header: 'Status', cell: (row) => <Badge tone={tone[row.status]}>{label[row.status]}</Badge> },
  { header: 'Valid until', cell: (row) => {
    const expired = row.status !== 'accepted' && daysUntil(row.validUntil) < 0;
    return <span className={expired ? 'text-bad' : undefined}>{fmtDate(row.validUntil)}{expired ? ' · expired' : ''}</span>;
  } },
];
