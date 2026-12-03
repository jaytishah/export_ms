'use client';

import Link from 'next/link';
import type { OrderListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { orderColumns } from '@/components/sales-columns';

export default function OrdersPage() {
  return (
    <Register<OrderListRow>
      title="Sales orders" endpoint="/v1/sales/orders" searchLabel="Search sales orders" placeholder="Search order, buyer or PO"
      intro="Confirmed orders with their export document status. Open one to set terms, payment milestones and packing."
      empty="No sales orders yet" rowKey={(row) => row.number}
      emptyHint={<>Orders are confirmed from an accepted quotation. Start from an <Link className="font-medium text-accent-700 hover:underline" href="/sales/enquiries">enquiry</Link>.</>}
      columns={orderColumns}
    />
  );
}
