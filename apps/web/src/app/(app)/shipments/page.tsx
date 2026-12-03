'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { SHIPMENT_MODE_LABELS, SHIPMENT_STATES, SHIPMENT_STATE_LABELS, type ShipmentListRow, type ShipmentState } from '@jahaaz/shared';
import { Badge, Card, Empty, ErrorNote, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { STATE_TONE } from './state-tone';

export default function ShipmentsPage() {
  const { data: me } = useMe();
  const allowed = !!me?.permissions.includes('shipments.read');
  const [q, setQ] = useState('');
  const [state, setState] = useState<ShipmentState | ''>('');
  const list = useQuery({ queryKey: ['shipments', q, state], queryFn: () => api<ShipmentListRow[]>(`/v1/shipments${qs({ q, state })}`), enabled: allowed });
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view shipments.')} />;
  return (
    <div className="space-y-4">
      <PageHeader title="Shipments"><p className="mt-0.5 text-[13px] text-muted">One per sales order: booking, containers, milestones and port charges.</p></PageHeader>
      <div className="flex flex-wrap gap-2">
        <Input className="max-w-xs" aria-label="Search shipments" placeholder="Search shipment, order, buyer, booking or B/L" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="Filter by state" className="w-40" value={state} onChange={(e) => setState(e.target.value as ShipmentState | '')}>
          <option value="">All states</option>
          {SHIPMENT_STATES.map((s) => <option key={s} value={s}>{SHIPMENT_STATE_LABELS[s]}</option>)}
        </Select>
      </div>
      <ErrorNote error={list.error} />
      {list.isPending ? <Spinner /> : !list.data?.length ? (
        <Card><Empty title={q || state ? 'No shipments match' : 'No shipments yet'}>A shipment starts when a <Link className="font-medium text-accent-700 hover:underline" href="/sales/orders">sales order</Link> is confirmed.</Empty></Card>
      ) : (
        <Card flush className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted">
              <tr>{['Shipment', 'Order and buyer', 'Mode', 'To', 'ETD', 'ETA', 'Containers', 'State'].map((h) => <th key={h} scope="col" className="px-4 py-2">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-2.5"><Link className="ref font-medium text-accent-700 hover:underline" href={`/shipments/${s.id}`}>{s.number}</Link></td>
                  <td className="px-4 py-2.5"><span className="ref">{s.salesOrderNumber}</span><span className="block text-xs text-muted">{s.buyerName}</span></td>
                  <td className="px-4 py-2.5">{s.mode ? SHIPMENT_MODE_LABELS[s.mode] : '—'}</td>
                  <td className="px-4 py-2.5">{s.portOfDischarge ?? '—'}</td>
                  <td className="px-4 py-2.5">{s.etd ? fmtDate(s.etd) : '—'}</td>
                  <td className="px-4 py-2.5">{s.eta ? fmtDate(s.eta) : '—'}</td>
                  <td className="tnum px-4 py-2.5">{s.containers || '—'}</td>
                  <td className="px-4 py-2.5"><Badge tone={STATE_TONE[s.state]}>{SHIPMENT_STATE_LABELS[s.state]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
