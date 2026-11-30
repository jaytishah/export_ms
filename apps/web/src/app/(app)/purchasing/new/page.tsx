'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import type { SavePurchaseOrder } from '@jahaaz/shared';
import { PurchaseOrderForm } from '@/components/purchase-order-form';
import { Card, ErrorNote, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/providers';

type SalesOrderLine = { productId: string; quantity: string; sku: string; description: string };

function NewPurchaseOrder() {
  const router = useRouter();
  const salesOrderId = useSearchParams().get('salesOrderId') ?? '';
  const { data: me } = useMe();
  // Back-to-back start: copy the export order's products and quantities; rates come from the supplier.
  const source = useQuery({
    queryKey: ['po-source', salesOrderId],
    queryFn: () => api<SalesOrderLine[]>(`/v1/purchasing/sales-orders/${salesOrderId}/lines`),
    enabled: !!salesOrderId,
  });
  if (!me?.permissions.includes('purchase.write')) return <ErrorNote error={new Error('You do not have permission to raise purchase orders.')} />;
  if (salesOrderId && source.isPending) return <Spinner label="Loading sales order lines" />;
  const initial: Partial<SavePurchaseOrder> = salesOrderId && source.data
    ? { salesOrderId, lines: source.data.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: '', gstPct: '18' })) }
    : {};
  const labels = Object.fromEntries((source.data ?? []).map((l) => [l.productId, `${l.sku} · ${l.description}`]));
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/purchasing" className="hover:underline">Purchase orders</Link>} title="New purchase order" />
      <ErrorNote error={source.error} />
      <Card>
        <PurchaseOrderForm initial={initial} productLabels={labels} onCancel={() => router.push('/purchasing')}
          onSave={async (values) => {
            const created = await api<{ id: string }>('/v1/purchasing/orders', { method: 'POST', json: values });
            router.push(`/purchasing/${created.id}`);
          }} />
      </Card>
    </div>
  );
}

export default function NewPurchaseOrderPage() {
  return <Suspense fallback={<Spinner />}><NewPurchaseOrder /></Suspense>;
}
