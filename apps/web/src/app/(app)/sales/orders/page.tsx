'use client';

import Link from 'next/link';
import type { OrderListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { Badge } from '@/components/ui';
import { fmtAmount, fmtDate } from '@/lib/format';

const documentBadge = {
  not_issued: <Badge>Not issued</Badge>,
  current: <Badge tone="ok">Issued</Badge>,
  stale: <Badge tone="warn">Out of date</Badge>,
} as const;

export default function OrdersPage() {
  return (
    <Register<OrderListRow>
      title="Sales orders" endpoint="/v1/sales/orders" searchLabel="Search sales orders" placeholder="Search order, buyer or PO"
      intro="Confirmed orders with their export document status. Open one to set terms, payment milestones and packing."
      empty="No sales orders yet. Confirm one from an accepted quotation." rowKey={(row) => row.number}
      columns={[
        { header: 'Order', cell: (row) => (
          <>
            <Link className="font-medium text-teal-700 hover:underline" href={`/sales/enquiries/${row.enquiryId}`}>{row.number}</Link>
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
          </div>
        ) },
        { header: 'Documents', cell: (row) => documentBadge[row.documents] },
        { header: 'Confirmed', cell: (row) => fmtDate(row.createdAt) },
      ]}
    />
  );
}
