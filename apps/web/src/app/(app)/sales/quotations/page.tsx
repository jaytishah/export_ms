'use client';

import Link from 'next/link';
import type { QuoteListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { quoteColumns } from '@/components/sales-columns';

export default function QuotationsPage() {
  return (
    <Register<QuoteListRow>
      title="Quotations" endpoint="/v1/sales/quotations" searchLabel="Search quotations" placeholder="Search quote, buyer or enquiry"
      intro="Every quotation at its current revision. Open one to revise, approve, send or record acceptance."
      empty="No quotations yet" rowKey={(row) => row.number}
      emptyHint={<>Quotations are priced from an enquiry. Open an <Link className="font-medium text-accent-700 hover:underline" href="/sales/enquiries">enquiry</Link> and choose Create quotation.</>}
      columns={quoteColumns}
    />
  );
}
