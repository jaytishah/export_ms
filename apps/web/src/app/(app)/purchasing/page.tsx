'use client';

import Link from 'next/link';
import { PURCHASE_STATUS_LABELS, type PurchaseOrderRow, type PurchaseStatus } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { Badge } from '@/components/ui';
import { fmtAmount, fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';

const statusTone: Record<PurchaseStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = {
  draft: 'neutral', approved: 'accent', sent: 'accent', closed: 'ok', cancelled: 'warn',
};

export default function PurchaseOrdersPage() {
  const { data: me } = useMe();
  return (
    <Register<PurchaseOrderRow>
      title="Purchase orders" endpoint="/v1/purchasing/orders" searchLabel="Search purchase orders" placeholder="Search PO, supplier or sales order"
      intro="Orders to suppliers, linked to the export orders they buy for." empty="No purchase orders yet" perms={['purchase.read']}
      rowKey={(row) => row.id}
      emptyHint={<>Raise a purchase order from a confirmed <Link className="font-medium text-accent-700 hover:underline" href="/sales/orders">sales order</Link> to buy back-to-back, or start a standalone one with New purchase order. Suppliers come from <Link className="font-medium text-accent-700 hover:underline" href="/masters/party">Suppliers &amp; partners</Link>.</>}
      actions={me?.permissions.includes('purchase.write') && (
        <Link href="/purchasing/new" className="inline-flex h-8 items-center rounded-md bg-accent-700 px-3 text-[13px] font-medium text-white hover:bg-accent-800">New purchase order</Link>
      )}
      columns={[
        { header: 'Purchase order', cell: (row) => <Link className="ref font-medium text-accent-700 hover:underline" href={`/purchasing/${row.id}`}>{row.number}</Link> },
        { header: 'Supplier', cell: (row) => row.supplierName },
        { header: 'For order', cell: (row) => row.salesOrderNumber ?? '—' },
        { header: 'Value (INR)', numeric: true, cell: (row) => fmtAmount(row.total) },
        { header: 'Status', cell: (row) => <Badge tone={statusTone[row.status]}>{PURCHASE_STATUS_LABELS[row.status]}</Badge> },
        { header: 'Delivery by', cell: (row) => fmtDate(row.expectedDate) },
      ]}
    />
  );
}
