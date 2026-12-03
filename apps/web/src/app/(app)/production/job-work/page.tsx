'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { JobWorkRow } from '@jahaaz/shared';
import { Badge, Card, ErrorNote, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';

export default function JobWorkListPage() {
  const { data: me } = useMe();
  const rows = useQuery({ queryKey: ['/v1/production/job-work'], queryFn: () => api<JobWorkRow[]>('/v1/production/job-work') });
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="max-w-6xl space-y-4">
      <PageHeader eyebrow={<Link href="/production" className="hover:underline">Production</Link>} title="Job work"
        actions={me?.permissions.includes('production.write') && <Link href="/production/job-work/new" className="inline-flex h-8 items-center rounded-md bg-accent-700 px-3 text-[13px] font-medium text-white hover:bg-accent-800">New job-work order</Link>}>
        <p className="mt-0.5 text-[13px] text-muted">Material sent to job workers on challans, what came back, and how long the rest can stay out before it counts as supplied.</p>
      </PageHeader>
      <Card flush>
        {rows.isPending ? <Spinner /> : <ErrorNote error={rows.error} />}
        {rows.data && (rows.data.length === 0 ? <p className="p-4 text-[13px] text-muted">No job-work orders yet. Set up the processor as a partner of type &quot;job worker&quot;, then create an order.</p> : (
          <table className="w-full text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted"><tr>
              <th scope="col" className="px-3 py-2">Order</th><th scope="col" className="px-3 py-2">Job worker</th><th scope="col" className="px-3 py-2">Process</th>
              <th scope="col" className="px-3 py-2 text-right">Sent</th><th scope="col" className="px-3 py-2 text-right">Processed back</th>
              <th scope="col" className="px-3 py-2">Earliest return due</th><th scope="col" className="px-3 py-2">Status</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.data.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2"><Link className="ref font-medium text-accent-700 hover:underline" href={`/production/job-work/${r.id}`}>{r.number}</Link></td>
                  <td className="px-3 py-2">{r.partyName}</td>
                  <td className="px-3 py-2">{r.process}<span className="block text-xs text-muted">{r.inputSku} → {r.outputSku}</span></td>
                  <td className="tnum px-3 py-2 text-right">{fmtQuantity(r.sent)}</td>
                  <td className="tnum px-3 py-2 text-right">{fmtQuantity(r.processedReturned)}</td>
                  <td className="px-3 py-2">{r.nextDue ? <>{fmtDate(r.nextDue)}{r.nextDue < today && <Badge tone="warn" className="ml-1">Overdue</Badge>}</> : '—'}</td>
                  <td className="px-3 py-2"><Badge tone={r.status === 'open' ? 'accent' : 'ok'}>{r.status === 'open' ? 'Open' : 'Closed'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </Card>
    </div>
  );
}
