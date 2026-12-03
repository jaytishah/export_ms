'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import type { Deal, PipelineBoard } from '@jahaaz/shared';
import { DealForm, dealPath, dealValues } from '@/components/deal-form';
import { Badge, Dialog, ErrorNote, PageHeader, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { daysUntil, fmtAmount, fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';

const endpoint = '/v1/sales/pipeline';
/** Cards shown per column before "Show more": long columns hid the rest of the board. */
const COLUMN_LIMIT = 10;

function DealCard({ deal, stages, canWrite, onMove, onEdit }: {
  deal: Deal; stages: PipelineBoard['stages']; canWrite: boolean;
  onMove: (deal: Deal, stageId: string) => void; onEdit: (deal: Deal) => void;
}) {
  const overdue = deal.nextStepDue ? daysUntil(deal.nextStepDue) < 0 : false;
  return (
    <li draggable={canWrite} onDragStart={(event) => event.dataTransfer.setData('text/deal', deal.id)}
      className="space-y-1.5 rounded-md border border-line bg-white p-2.5 text-[13px] shadow-sm">
      <Link href={`/sales/enquiries/${deal.id}`} className="block font-medium text-accent-700 hover:underline">{deal.title}</Link>
      <p className="text-xs text-muted">{deal.buyerName}</p>
      {deal.value && deal.currency && (
        <p className="tnum">{deal.currency} {fmtAmount(deal.value)}{deal.valueSource === 'estimate' && <span className="text-xs text-muted"> est.</span>}</p>
      )}
      {deal.nextStep && (
        <p className={overdue ? 'text-bad' : 'text-muted'}>
          {deal.nextStep}{deal.nextStepDue && ` · ${overdue ? 'overdue since' : 'due'} ${fmtDate(deal.nextStepDue)}`}
        </p>
      )}
      {deal.outcomeReason && <p className="text-xs text-muted">{deal.outcomeReason}</p>}
      {canWrite && (
        <div className="flex items-center gap-2 pt-1">
          <label className="sr-only" htmlFor={`move-${deal.id}`}>Move {deal.title} to stage</label>
          <Select id={`move-${deal.id}`} value={deal.stageId} className="h-7 text-xs" onChange={(event) => onMove(deal, event.target.value)}>
            {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
          </Select>
          <button type="button" className="shrink-0 text-xs font-medium text-accent-700 hover:underline" onClick={() => onEdit(deal)}
            aria-label={`Edit deal ${deal.title}`}>Edit</button>
        </div>
      )}
    </li>
  );
}

function Board({ canWrite }: { canWrite: boolean }) {
  const queryClient = useQueryClient();
  const board = useQuery({ queryKey: [endpoint], queryFn: () => api<PipelineBoard>(endpoint) });
  const [editing, setEditing] = useState<{ deal: Deal; stageId?: string } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const refresh = () => queryClient.invalidateQueries({ queryKey: [endpoint] });
  const move = useMutation({
    mutationFn: ({ deal, stageId }: { deal: Deal; stageId: string }) => api(dealPath(deal.id), { method: 'PATCH', json: dealValues(deal, stageId) }),
    onSettled: refresh,
  });
  if (board.isPending) return <Spinner label="Loading pipeline" />;
  if (!board.data) return <ErrorNote error={board.error} />;
  const { stages } = board.data;
  const onMove = (deal: Deal, stageId: string) => {
    if (stageId === deal.stageId) return;
    const target = stages.find((stage) => stage.id === stageId);
    // Won and lost need a reason (and won an accepted quote), so they open the full form.
    if (target?.outcome !== 'open') setEditing({ deal, stageId });
    else move.mutate({ deal, stageId });
  };
  const byId = new Map(stages.flatMap((stage) => stage.deals.map((deal) => [deal.id, deal] as const)));

  return (
    <>
      <ErrorNote error={move.error} />
      <div className="flex gap-3 overflow-x-auto pb-3" aria-busy={move.isPending}>
        {stages.map((stage) => (
          <section key={stage.id} aria-labelledby={`stage-${stage.id}`} className="flex w-64 shrink-0 flex-col rounded-lg bg-paper p-2"
            onDragOver={(event) => { if (canWrite) event.preventDefault(); }}
            onDrop={(event) => { const deal = byId.get(event.dataTransfer.getData('text/deal')); if (deal) onMove(deal, stage.id); }}>
            <header className="mb-2 px-1">
              <div className="flex items-center justify-between gap-2">
                <h2 id={`stage-${stage.id}`} className="text-[13px] font-semibold">{stage.name}</h2>
                <Badge tone={stage.outcome === 'won' ? 'ok' : stage.outcome === 'lost' ? 'neutral' : 'accent'}>{stage.deals.length}</Badge>
              </div>
              <p className="text-xs text-muted">{stage.probabilityPct}% win probability</p>
              {stage.totals.map((total) => (
                <p key={total.currency} className="tnum text-xs text-muted">
                  {total.currency} {fmtAmount(total.value)} · weighted {fmtAmount(total.weighted)}
                </p>
              ))}
            </header>
            <ul className="space-y-2">
              {(expanded.has(stage.id) ? stage.deals : stage.deals.slice(0, COLUMN_LIMIT)).map((deal) => (
                <DealCard key={deal.id} deal={deal} stages={stages} canWrite={canWrite} onMove={onMove} onEdit={(d) => setEditing({ deal: d })} />
              ))}
            </ul>
            {stage.deals.length > COLUMN_LIMIT && (
              <button type="button" className="mt-2 rounded px-1 text-left text-xs font-medium text-accent-700 hover:underline"
                onClick={() => setExpanded((current) => { const next = new Set(current); if (next.has(stage.id)) next.delete(stage.id); else next.add(stage.id); return next; })}>
                {expanded.has(stage.id) ? 'Show fewer' : `Show ${stage.deals.length - COLUMN_LIMIT} more`}
              </button>
            )}
          </section>
        ))}
      </div>
      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) setEditing(null); }} title={editing ? `Deal: ${editing.deal.title}` : 'Deal'} wide>
        {editing && (
          <DealForm deal={editing.deal} stages={stages} stageId={editing.stageId}
            onSaved={() => { setEditing(null); void refresh(); }} onCancel={() => setEditing(null)} />
        )}
      </Dialog>
    </>
  );
}

export default function PipelinePage() {
  const { data: me, isPending, error } = useMe();
  if (isPending) return <Spinner />;
  if (error) return <ErrorNote error={error} />;
  if (!me?.tenant || !me.permissions.includes('buyers.read') || !me.permissions.includes('products.read')) {
    return <ErrorNote error={new Error('You do not have permission to view the pipeline in this workspace.')} />;
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Pipeline">
        <p className="mt-0.5 text-[13px] text-muted">Drag a deal between stages, or use its stage menu. Stages are set under Company setup.</p>
      </PageHeader>
      <Board key={me.tenant.id} canWrite={me.permissions.includes('buyers.write')} />
    </div>
  );
}
