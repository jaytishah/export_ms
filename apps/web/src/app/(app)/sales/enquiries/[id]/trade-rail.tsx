'use client';

import { Check } from 'lucide-react';
import type { TradeWorkspace } from '@jahaaz/shared';
import { cx } from '@/components/ui';

type State = 'done' | 'current' | 'attention' | 'pending';
interface Step { key: string; label: string; ref: string | null; note: string; state: State }

/** Where the export order stands, derived only from the workspace: each step of the chain and its document. */
function steps(w: TradeWorkspace): Step[] {
  const { quote, proforma, order, shipment, documents } = w;
  const amending = !!quote && !!order && quote.orderRevision !== null && quote.orderRevision !== quote.revision;
  const latest = (kind: string) => documents.filter((d) => d.kind === kind).sort((a, b) => b.revision - a.revision)[0];
  const issued = ['commercial_invoice', 'packing_list'].map(latest);
  const allIssued = issued.every(Boolean);
  const current = !!shipment && allIssued && issued.every((d) => d!.sourceVersion === shipment.version);

  return [
    {
      key: 'quotation', label: 'Quotation', ref: quote ? `${quote.number} r${quote.revision}` : null,
      note: !quote ? 'Not priced yet' : amending ? 'Amendment awaiting buyer' : quote.status === 'accepted' ? 'Accepted' : `${quote.status[0]!.toUpperCase()}${quote.status.slice(1)}`,
      state: !quote ? 'current' : amending ? 'attention' : quote.status === 'accepted' ? 'done' : 'current',
    },
    {
      key: 'proforma', label: 'Pro forma', ref: proforma?.number ?? null,
      note: proforma ? 'Issued' : quote?.status === 'accepted' ? 'Ready to create' : 'After acceptance',
      state: proforma ? 'done' : quote?.status === 'accepted' ? 'current' : 'pending',
    },
    {
      key: 'order', label: 'Sales order', ref: order?.number ?? null,
      note: !order ? (proforma ? 'Ready to confirm' : 'After pro forma') : !order.terms ? 'Terms missing' : order.milestones.length ? 'Confirmed' : 'No payment plan',
      state: !order ? (proforma ? 'current' : 'pending') : !order.terms || !order.milestones.length ? 'attention' : 'done',
    },
    {
      key: 'packing', label: 'Packing', ref: shipment?.number ?? null,
      note: !shipment ? 'After order' : shipment.packing ? `Version ${shipment.version}` : 'Not recorded',
      state: !shipment ? 'pending' : shipment.packing ? 'done' : 'current',
    },
    {
      key: 'documents', label: 'Documents', ref: issued[0] ? `${issued[0].number} r${issued[0].revision}` : null,
      note: !shipment?.packing ? 'After packing' : !allIssued ? 'Ready to issue' : current ? 'Issued and current' : 'Out of date',
      state: !shipment?.packing ? 'pending' : !allIssued ? 'current' : current ? 'done' : 'attention',
    },
  ];
}

const MARK: Record<State, string> = {
  done: 'border-accent-700 bg-accent-700 text-white',
  current: 'border-accent-700 bg-white text-accent-700 ring-4 ring-accent-50',
  attention: 'border-warn bg-white text-warn ring-4 ring-warn-50',
  pending: 'border-line bg-white text-navy-300',
};
const STATE_TEXT: Record<State, string> = { done: 'done', current: 'next step', attention: 'needs attention', pending: 'not started' };

export function TradeRail({ workspace }: { workspace: TradeWorkspace }) {
  const list = steps(workspace);
  // On phones: five marks in a row, then the step that needs doing next (or the last one when all are done).
  const focus = list.find((step) => step.state === 'attention' || step.state === 'current') ?? list[list.length - 1]!;
  return (
    <nav aria-label="Order progress" className="rounded-lg border border-line bg-white px-4 py-3">
      <div className="sm:hidden">
        <ol className="flex items-center" aria-hidden>
          {list.map((step, i) => (
            <li key={step.key} className={cx('flex items-center', i < list.length - 1 && 'flex-1')}>
              <span className={cx('flex size-6 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-semibold', MARK[step.state])}>
                {step.state === 'done' ? <Check className="size-3" strokeWidth={3} /> : step.state === 'attention' ? '!' : i + 1}
              </span>
              {i < list.length - 1 && <span className={cx('mx-1 h-0.5 flex-1', step.state === 'done' ? 'bg-accent-700' : 'bg-line')} />}
            </li>
          ))}
        </ol>
        <a href={`#${focus.key}`} className="mt-2 block">
          <span className="font-display text-[12px] font-semibold tracking-wide uppercase">{focus.label}</span>
          <span className="ref ml-2 text-[12px] text-muted">{focus.ref ?? ''}</span>
          <span className={cx('block text-[12px]', focus.state === 'attention' ? 'font-medium text-warn' : 'text-muted')}>{focus.note}</span>
        </a>
      </div>
      <ol className="hidden sm:grid sm:grid-cols-5">
        {list.map((step, i) => (
          <li key={step.key} className="relative min-w-0">
            {/* Connector from this step's mark to the next one; filled once this step is done. */}
            {i < list.length - 1 && (
              <span aria-hidden className={cx('absolute top-[13px] left-9 hidden h-0.5 w-[calc(100%-2.75rem)] sm:block', step.state === 'done' ? 'bg-accent-700' : 'bg-line')} />
            )}
            <a href={`#${step.key}`} className="group relative flex items-start gap-2.5 rounded-md pr-3 sm:flex-col sm:gap-1.5 focus-visible:outline-offset-4">
              <span className={cx('flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-semibold', MARK[step.state])}>
                {step.state === 'done' ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : step.state === 'attention' ? '!' : i + 1}
              </span>
              <span className="min-w-0">
                <span className="font-display block text-[12px] font-semibold tracking-wide text-ink uppercase group-hover:text-accent-700">{step.label}</span>
                <span className="ref block truncate text-[12px] text-muted">{step.ref ?? '—'}</span>
                <span className={cx('block text-[11px]', step.state === 'attention' ? 'font-medium text-warn' : 'text-muted')}>
                  {step.note}<span className="sr-only">, {STATE_TEXT[step.state]}</span>
                </span>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
