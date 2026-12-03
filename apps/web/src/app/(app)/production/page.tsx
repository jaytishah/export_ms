'use client';

import Link from 'next/link';
import { WORK_ORDER_STATUS_LABELS, type WorkOrderRow, type WorkOrderStatus } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { Badge } from '@/components/ui';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

const woTone: Record<WorkOrderStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { draft: 'neutral', released: 'accent', completed: 'ok', cancelled: 'warn' };
const linkCls = 'inline-flex h-8 items-center rounded-md px-3 text-[13px] font-medium';

export default function WorkOrdersPage() {
  const { data: me } = useMe();
  const canWrite = me?.permissions.includes('production.write');
  return (
    <Register<WorkOrderRow>
      title="Work orders" endpoint="/v1/production/work-orders" searchLabel="Search work orders" placeholder="Search WO, SKU or product"
      intro="What the plant is making, from which BOM, with material issued and output reported." empty="No work orders yet" perms={['production.read']}
      rowKey={(row) => row.id}
      emptyHint={<>A work order needs an active <Link className="font-medium text-accent-700 hover:underline" href="/production/boms">bill of materials</Link> for the product. Create one, activate it, then start a work order.</>}
      actions={<>
        <Link href="/production/job-work" className={`${linkCls} border border-line bg-white hover:bg-navy-100/60`}>Job work</Link>
        <Link href="/production/planning" className={`${linkCls} border border-line bg-white hover:bg-navy-100/60`}>Planning &amp; trace</Link>
        <Link href="/production/boms" className={`${linkCls} border border-line bg-white hover:bg-navy-100/60`}>Bills of materials</Link>
        {canWrite && <Link href="/production/new" className={`${linkCls} bg-accent-700 text-white hover:bg-accent-800`}>New work order</Link>}
      </>}
      columns={[
        { header: 'Work order', cell: (row) => <Link className="ref font-medium text-accent-700 hover:underline" href={`/production/${row.id}`}>{row.number}</Link> },
        { header: 'Product', cell: (row) => <>{row.description}<span className="block text-xs text-muted">{row.sku}</span></> },
        { header: 'Planned', numeric: true, cell: (row) => fmtQuantity(row.plannedQty) },
        { header: 'Made', numeric: true, cell: (row) => fmtQuantity(row.producedQty) },
        { header: 'Plant', cell: (row) => row.locationName },
        { header: 'For order', cell: (row) => row.salesOrderNumber ?? '—' },
        { header: 'Status', cell: (row) => <Badge tone={woTone[row.status]}>{WORK_ORDER_STATUS_LABELS[row.status]}</Badge> },
        { header: 'Due', cell: (row) => fmtDate(row.dueOn) },
      ]}
    />
  );
}
