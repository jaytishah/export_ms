'use client';

import type { QuoteListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { quoteColumns } from '@/components/sales-columns';

export default function QuotationsPage() {
  return (
    <Register<QuoteListRow>
      title="Quotations" endpoint="/v1/sales/quotations" searchLabel="Search quotations" placeholder="Search quote, buyer or enquiry"
      intro="Every quotation at its current revision. Open one to revise, approve, send or record acceptance."
      empty="No quotations yet. Price one from an enquiry." rowKey={(row) => row.number}
      columns={quoteColumns}
    />
  );
}
