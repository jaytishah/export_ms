'use client';

import Link from 'next/link';
import type { QuoteListRow, QuoteStatus } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { Badge } from '@/components/ui';
import { daysUntil, fmtAmount, fmtDate } from '@/lib/format';

const tone: Record<QuoteStatus, 'neutral' | 'teal' | 'ok'> = { draft: 'neutral', approved: 'teal', sent: 'teal', accepted: 'ok' };
const label: Record<QuoteStatus, string> = { draft: 'Draft', approved: 'Approved', sent: 'Sent', accepted: 'Accepted' };

export default function QuotationsPage() {
  return (
    <Register<QuoteListRow>
      title="Quotations" endpoint="/v1/sales/quotations" searchLabel="Search quotations" placeholder="Search quote, buyer or enquiry"
      intro="Every quotation at its current revision. Open one to revise, approve, send or record acceptance."
      empty="No quotations yet. Price one from an enquiry." rowKey={(row) => row.number}
      columns={[
        { header: 'Quotation', cell: (row) => (
          <>
            <Link className="font-medium text-teal-700 hover:underline" href={`/sales/enquiries/${row.enquiryId}`}>{row.number}</Link>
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
      ]}
    />
  );
}
