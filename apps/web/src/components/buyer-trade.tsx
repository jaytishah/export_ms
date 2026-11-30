'use client';

import { useQuery } from '@tanstack/react-query';
import type { BuyerTradeSummary, OrderListRow, QuoteListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { orderColumns, quoteColumns } from '@/components/sales-columns';
import { Card, DocField, ErrorNote, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate } from '@/lib/format';

/** Buyer 360: headline trade figures plus this buyer's quotations and orders. */
export function BuyerTrade({ buyerId }: { buyerId: string }) {
  const summary = useQuery({
    queryKey: ['buyer-summary', buyerId],
    queryFn: () => api<BuyerTradeSummary>(`/v1/sales/buyers/${buyerId}/summary`),
  });
  const without = (columns: typeof orderColumns | typeof quoteColumns) => columns.filter((column) => column.header !== 'Buyer');
  return (
    <div className="space-y-4">
      <Card>
        {summary.isPending ? <Spinner label="Loading trade summary" /> : !summary.data ? <ErrorNote error={summary.error} /> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <DocField label="Enquiries" value={summary.data.enquiries} />
            <DocField label="Open quotations" value={summary.data.openQuotes} />
            <DocField label="Orders" value={summary.data.orders} />
            <DocField label="Order value" value={summary.data.orderValue.length
              ? summary.data.orderValue.map((v) => `${v.currency} ${fmtAmount(v.total)}`).join(' · ') : '—'} />
            <DocField label="Last order" value={summary.data.lastOrderAt ? fmtDate(summary.data.lastOrderAt) : '—'} />
          </div>
        )}
      </Card>
      <Register<OrderListRow> embedded title="Orders" intro="" endpoint="/v1/sales/orders" params={{ buyerId }}
        searchLabel="Search this buyer's orders" placeholder="Search order or PO" empty="No orders from this buyer yet."
        columns={without(orderColumns) as typeof orderColumns} rowKey={(row) => row.number} />
      <Register<QuoteListRow> embedded title="Quotations" intro="" endpoint="/v1/sales/quotations" params={{ buyerId }}
        searchLabel="Search this buyer's quotations" placeholder="Search quote or enquiry" empty="No quotations for this buyer yet."
        columns={without(quoteColumns) as typeof quoteColumns} rowKey={(row) => row.number} />
    </div>
  );
}
