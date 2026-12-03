'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import type { PlannedOrder } from '@jahaaz/shared';
import { Badge, Button, Card, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { fmtDate, fmtQuantity } from '@/lib/format';

type Planned = PlannedOrder & { sku?: string; description?: string; unit?: string };
interface MrpResult { today: string; makeDays: number; buyDays: number; demandLines: number; planned: Planned[] }
interface TraceResult { start: string; nodes: string[]; edges: { from: string; to: string; kind: string; ref: string; depth: number }[] }

export default function PlanningPage() {
  const [days, setDays] = useState({ makeDays: '7', buyDays: '14' });
  const [applied, setApplied] = useState(days);
  const mrp = useQuery({ queryKey: ['mrp', applied], queryFn: () => api<MrpResult>(`/v1/production/mrp${qs(applied)}`) });
  const [lot, setLot] = useState({ sku: '', batch: '', direction: 'forward' });
  const trace = useMutation({ mutationFn: () => api<TraceResult>(`/v1/production/trace${qs(lot)}`) });
  const late = mrp.data?.planned.filter((p) => p.late).length ?? 0;

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader eyebrow={<Link href="/production" className="hover:underline">Production</Link>} title="Planning and traceability">
        <p className="mt-0.5 text-[13px] text-muted">What to make and buy to meet open sales orders, and where a lot came from or went.</p>
      </PageHeader>

      <Card title="Material requirements (MRP)">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setApplied(days); }}>
          <Field label="Make lead time (days)" htmlFor="mk"><Input id="mk" inputMode="numeric" value={days.makeDays} onChange={(e) => setDays({ ...days, makeDays: e.target.value })} /></Field>
          <Field label="Buy lead time (days)" htmlFor="by"><Input id="by" inputMode="numeric" value={days.buyDays} onChange={(e) => setDays({ ...days, buyDays: e.target.value })} /></Field>
          <Button type="submit" busy={mrp.isFetching}>Run MRP</Button>
        </form>
        <ErrorNote error={mrp.error} />
        {mrp.isPending ? <Spinner /> : mrp.data && (
          <>
            <p className="mt-3 text-[13px] text-muted">
              {mrp.data.demandLines} open order line{mrp.data.demandLines === 1 ? '' : 's'} netted against stock, open POs and work orders.
              {' '}{mrp.data.planned.length} planned order{mrp.data.planned.length === 1 ? '' : 's'}{late ? `, ${late} already late to start` : ''}.
            </p>
            {mrp.data.planned.length === 0 ? <p className="mt-2 text-[13px]">Stock and open supply cover every open order. Nothing to plan.</p> : (
              <table className="mt-3 w-full text-left text-[13px]">
                <thead className="bg-paper text-xs text-muted"><tr>
                  <th scope="col" className="px-3 py-2">Product</th><th scope="col" className="px-3 py-2">Action</th>
                  <th scope="col" className="px-3 py-2 text-right">Short by</th><th scope="col" className="px-3 py-2 text-right">Plan</th>
                  <th scope="col" className="px-3 py-2">Start by</th><th scope="col" className="px-3 py-2">Needed by</th><th scope="col" className="px-3 py-2">For</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {mrp.data.planned.map((p) => (
                    <tr key={p.productId}>
                      <td className="px-3 py-2">{p.description}<span className="block text-xs text-muted">{p.sku}{p.level > 0 && ` · level ${p.level}`}</span></td>
                      <td className="px-3 py-2"><Badge tone={p.action === 'make' ? 'accent' : 'neutral'}>{p.action === 'make' ? 'Make' : 'Buy'}</Badge></td>
                      <td className="tnum px-3 py-2 text-right">{fmtQuantity(p.netRequirement)}</td>
                      <td className="tnum px-3 py-2 text-right font-medium">{fmtQuantity(p.quantity)} {p.unit}</td>
                      <td className="px-3 py-2">{fmtDate(p.startBy)}{p.late && <Badge tone="warn"> Late</Badge>}</td>
                      <td className="px-3 py-2">{fmtDate(p.dueOn)}</td>
                      <td className="px-3 py-2 text-xs text-muted">{p.refs.join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </Card>

      <Card title="Lot trace">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); trace.mutate(); }}>
          <Field label="SKU" htmlFor="t-sku"><Input id="t-sku" value={lot.sku} onChange={(e) => setLot({ ...lot, sku: e.target.value })} /></Field>
          <Field label="Batch / lot" htmlFor="t-batch"><Input id="t-batch" value={lot.batch} onChange={(e) => setLot({ ...lot, batch: e.target.value })} /></Field>
          <Field label="Direction" htmlFor="t-dir">
            <select id="t-dir" className="h-8 rounded-md border border-line bg-white px-2 text-[13px]" value={lot.direction} onChange={(e) => setLot({ ...lot, direction: e.target.value })}>
              <option value="forward">Forward: where did it go?</option><option value="backward">Backward: what went into it?</option>
            </select>
          </Field>
          <Button type="submit" busy={trace.isPending} disabled={!lot.sku.trim() || !lot.batch.trim()}>Trace</Button>
        </form>
        <ErrorNote error={trace.error} />
        {trace.data && (trace.data.edges.length === 0 ? <p className="mt-3 text-[13px] text-muted">No movements recorded for {trace.data.start}.</p> : (
          <ol className="mt-3 space-y-1 text-[13px]">
            {trace.data.edges.map((e, i) => (
              <li key={i} style={{ paddingLeft: `${(e.depth - 1) * 1.25}rem` }}>
                <span className="ref">{e.from}</span> <span className="text-muted">→ {e.kind} ({e.ref}) →</span> <span className="ref">{e.to}</span>
              </li>
            ))}
          </ol>
        ))}
      </Card>
    </div>
  );
}
