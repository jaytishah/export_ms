'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { PURCHASE_STATUS_LABELS, type ListResponse, type PurchaseOrderRow } from '@jahaaz/shared';
import { ErrorNote } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtAmount } from '@/lib/format';

/** Purchase orders raised against this sales order, and a back-to-back start for a new one. */
export function LinkedPurchases({ salesOrderId, canRaise }: { salesOrderId: string; canRaise: boolean }) {
  const list = useQuery({
    queryKey: ['/v1/purchasing/orders', { salesOrderId }],
    queryFn: () => api<ListResponse<PurchaseOrderRow>>(`/v1/purchasing/orders${qs({ salesOrderId })}`),
    // POs are raised on another page; never show a cached "none yet" when coming back.
    refetchOnMount: 'always',
  });
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold">Purchase orders</h3>
        {canRaise && <Link className="text-[13px] font-medium text-accent-700 hover:underline" href={`/purchasing/new?salesOrderId=${salesOrderId}`}>Raise purchase order</Link>}
      </div>
      <ErrorNote error={list.error} />
      {list.data?.rows.length ? (
        <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
          {list.data.rows.map((po) => (
            <li key={po.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
              <Link className="text-accent-700 hover:underline" href={`/purchasing/${po.id}`}>{po.number}</Link>
              <span className="text-muted">{po.supplierName} · INR {fmtAmount(po.total)} · {PURCHASE_STATUS_LABELS[po.status]}</span>
            </li>
          ))}
        </ul>
      ) : list.data && <p className="text-[13px] text-muted">None yet.</p>}
    </div>
  );
}
