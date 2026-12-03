'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { Deal, PipelineBoard, QuoteStatus, TradeWorkspace } from '@jahaaz/shared';
import { DealForm, dealPath } from '@/components/deal-form';
import { Badge, Button, Card, DocField, ErrorNote, Field, Input, PageHeader, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount, fmtDate, fmtQuantity } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { documentJobPending, ExportDocuments } from './export-documents';
import { PackingForm } from './packing-form';
import { LinkedPurchases } from './linked-purchases';
import { OrderTerms } from './order-terms';
import { PaymentMilestones } from './payment-milestones';
import { Samples } from './samples';
import { TradeRail } from './trade-rail';
import { RecordTasks } from '@/components/tasks';
import { QuoteForm } from './quote-form';
import { CommercialLines } from './commercial-lines';
import { IncentiveEstimate } from './incentive-estimate';

const quoteLabels: Record<QuoteStatus, string> = { draft: 'Draft', approved: 'Approved', sent: 'Sent', accepted: 'Accepted' };

function QuoteSummary({ quote, endpoint }: { quote: NonNullable<TradeWorkspace['quote']>; endpoint: string }) {
  const { snapshot } = quote;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 pt-2 lg:grid-cols-4">
        <DocField label="Quotation" value={`${quote.number} · Rev ${quote.revision}`} />
        <DocField label="Seller" value={snapshot.exporter.name} />
        <DocField label="Incoterm" value={`${snapshot.incoterm.code} · ${snapshot.namedPlace}`} />
        <DocField label="Valid until" value={fmtDate(snapshot.validUntil)} />
      </div>
      <p className="text-[13px]"><span className="text-muted">Payment terms </span>{snapshot.paymentTerms}</p>
      <CommercialLines snapshot={snapshot} />
      <IncentiveEstimate estimate={quote.incentives} validUntil={snapshot.validUntil} />
      <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/quote/${quote.revision}/pdf`}
        aria-label={`Download quotation revision ${quote.revision}`}>Download quotation PDF</a>
      {quote.reference && <p className="text-[13px]"><span className="text-muted">Acceptance reference </span>{quote.reference}</p>}
      {quote.history.length > 1 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-medium text-accent-700">Quotation revision history</summary>
          <ul className="mt-2 space-y-1 pl-4 text-muted">
            {quote.history.map((revision) => (
              <li key={revision.revision}>Revision {revision.revision} · {fmtDate(revision.createdAt)} · {revision.currency} {revision.total} · <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/quote/${revision.revision}/pdf`} aria-label={`Download quotation revision ${revision.revision}`}>PDF</a></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type TradeAction = { path: string; method?: 'POST' | 'PATCH'; body?: unknown };

function Workflow({ id, tenantId, permissions }: { id: string; tenantId: string; permissions: string[] }) {
  const endpoint = `/v1/sales/enquiries/${id}/trade`;
  const queryKey = ['trade-workspace', tenantId, id];
  const client = useQueryClient();
  const [editingQuote, setEditingQuote] = useState(false);
  const [editingPacking, setEditingPacking] = useState(false);
  const [reference, setReference] = useState('');
  const [buyerPo, setBuyerPo] = useState('');
  const query = useQuery({
    queryKey,
    queryFn: () => api<TradeWorkspace>(endpoint),
    refetchInterval: (active) => documentJobPending(active.state.data?.shipment?.issueJob?.status) ? 1200 : false,
  });
  const mutation = useMutation({
    mutationFn: ({ path, method = 'POST', body = {} }: TradeAction) => api(`${endpoint}/${path}`, { method, json: body }),
    onSuccess: () => client.invalidateQueries({ queryKey, exact: true }),
  });
  const command = async (action: TradeAction) => {
    try { await mutation.mutateAsync(action); return true; } catch { return false; }
  };
  const errorAt = (...paths: string[]) => paths.includes(mutation.variables?.path ?? '') ? mutation.error : null;
  const busy = mutation.isPending;
  const canWrite = permissions.includes('buyers.write');
  const canDraft = canWrite && permissions.includes('company.read') && permissions.includes('reference.read');
  if (query.isPending) return <Spinner />;
  if (!query.data) return <><Link href="/sales/enquiries" className="mb-3 inline-block text-accent-700 hover:underline">Enquiries</Link><ErrorNote error={query.error} /></>;
  const workspace = query.data;
  const { enquiry, quote, proforma, order, shipment } = workspace;
  const showQuoteForm = canDraft && editingQuote;
  const showPackingForm = !!shipment && canWrite && (!shipment.packing || editingPacking);

  return (
    <div className="max-w-[1440px] space-y-4">
      <PageHeader eyebrow={<Link href="/sales/enquiries" className="hover:underline">Enquiries</Link>} title={enquiry.title}>
        <p className="mt-0.5 text-[13px] text-muted">{enquiry.buyerName}</p>
      </PageHeader>
      <ErrorNote error={query.error} />
      <TradeRail workspace={workspace} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-4">
      <Card id="quotation" title="Quotation" actions={
        quote ? <Badge tone={quote.status === 'accepted' ? 'ok' : quote.status === 'sent' ? 'accent' : 'neutral'}>{quoteLabels[quote.status]}</Badge>
          : canDraft && !showQuoteForm && <Button type="button" variant="primary" size="sm" onClick={() => { mutation.reset(); setEditingQuote(true); }}>Create quotation</Button>
      }>
        <div className="space-y-3">
          <ErrorNote error={errorAt('quote', 'quote/status')} />
          {showQuoteForm ? (
            <QuoteForm key={quote?.revision ?? 0} workspace={workspace} tenantId={tenantId} busy={busy}
              onSave={async (draft) => { if (await command({ path: 'quote', body: draft })) setEditingQuote(false); }}
              onCancel={() => { mutation.reset(); setEditingQuote(false); }} />
          ) : quote ? (
            <>
              {quote.orderRevision && quote.orderRevision !== quote.revision && (
                <p className="rounded-md border border-warn/40 bg-warn-50 px-3 py-2 text-[13px]" role="status">
                  Order amendment in progress. The pro forma, order and documents follow revision {quote.orderRevision} until the buyer accepts revision {quote.revision}.
                </p>
              )}
              <QuoteSummary quote={quote} endpoint={endpoint} />
              {quote.status === 'sent' && canWrite && (
                <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  void command({ path: 'quote/status', body: { action: 'accept', revision: quote.revision, reference: reference.trim() } });
                }}>
                  <Field label="Acceptance reference" htmlFor="quote-acceptance" required className="w-64 max-w-full">
                    <Input id="quote-acceptance" value={reference} onChange={(event) => setReference(event.target.value)} required minLength={2} maxLength={160} />
                  </Field>
                  <Button type="submit" variant="primary" busy={busy}>Record acceptance</Button>
                </form>
              )}
              <div className="flex flex-wrap gap-2 empty:hidden">
                {quote.status === 'draft' && quote.approvalExceptions.length > 0 && (
                  <p className="basis-full rounded-md border border-warn/40 bg-warn-50 px-3 py-2 text-[13px]" role="status">
                    Needs exception approval: {quote.approvalExceptions.join('; ')}.
                    {!permissions.includes('sales.approve_exception') && ' An owner or admin must approve it.'}
                  </p>
                )}
                {quote.status === 'draft' && permissions.includes('sales.approve')
                  && (quote.approvalExceptions.length === 0 || permissions.includes('sales.approve_exception')) && (
                  <Button type="button" variant="primary" busy={busy} onClick={() => void command({ path: 'quote/status', body: { action: 'approve', revision: quote.revision } })}>Approve quotation</Button>
                )}
                {quote.status === 'approved' && canWrite && (
                  <Button type="button" variant="primary" busy={busy} onClick={() => void command({ path: 'quote/status', body: { action: 'mark_sent', revision: quote.revision } })}>Mark sent</Button>
                )}
                {canDraft && (
                  <Button type="button" disabled={busy} onClick={() => { mutation.reset(); setEditingQuote(true); }}>
                    {quote.status === 'accepted' ? 'Amend order' : 'Revise quotation'}
                  </Button>
                )}
                {quote.status !== 'draft' && <Link className="inline-flex h-8 items-center text-[13px] font-medium text-accent-700 hover:underline"
                  href={`/sales/enquiries/${id}/print/quotation`}>Print quotation</Link>}
              </div>
            </>
          ) : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {enquiry.lines.map((line) => (
                <li key={line.lineId} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13px]">
                  <span>{line.description} <span className="font-mono text-xs text-muted">{line.sku}</span></span>
                  <span className="tnum">{fmtQuantity(line.quantity)} {line.unit}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {(quote?.status === 'accepted' || proforma) && (
        <Card id="proforma" title="Pro forma invoice" actions={proforma && (
          <span className="flex gap-3">
            <Link className="text-[13px] font-medium text-accent-700 hover:underline" href={`/sales/enquiries/${id}/print/proforma`}>Print pro forma invoice</Link>
            <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/proforma/pdf`}>Download PI PDF</a>
          </span>
        )}>
          <div className="space-y-3">
            <ErrorNote error={errorAt('proforma')} />
            {proforma ? (
              <div className="grid gap-3 pt-2 sm:grid-cols-3">
                <DocField label="PI number" value={proforma.number} />
                <DocField label="Created" value={fmtDate(proforma.createdAt)} />
                {quote && (() => {
                  const followed = quote.history.find((h) => h.revision === (quote.orderRevision ?? quote.revision));
                  return followed && <DocField label="Total" value={`${followed.currency} ${fmtAmount(followed.total, quote.snapshot.currency.decimals)}`} />;
                })()}
              </div>
            ) : canWrite ? (
              <Button type="button" variant="primary" busy={busy} onClick={() => void command({ path: 'proforma' })}>Create pro forma invoice</Button>
            ) : <p className="text-[13px] text-muted">Pending creation</p>}
          </div>
        </Card>
      )}

      {proforma && (
        <Card id="order" title="Sales order">
          <div className="space-y-3">
            <ErrorNote error={errorAt('order')} />
            {order ? (
              <>
                <div className="grid grid-cols-2 gap-3 pt-2 lg:grid-cols-3">
                  <DocField label="Order number" value={order.number} />
                  <DocField label="Buyer PO reference" value={order.buyerPo} />
                </div>
                {order.terms && (
                  <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/order/contract.pdf`}>Download sales contract</a>
                )}
                <ErrorNote error={errorAt('order/terms')} />
                <OrderTerms key={`terms-${order.version}`} order={order} canWrite={canWrite} defaultDestination={quote ? `${quote.snapshot.namedPlace}, ${quote.snapshot.buyer.country}` : ''}
                  onSave={(terms) => command({ path: 'order/terms', method: 'PATCH', body: terms })} />
                {permissions.includes('purchase.read') && <LinkedPurchases salesOrderId={order.id} canRaise={permissions.includes('purchase.write')} />}
                <ErrorNote error={errorAt('order/milestones')} />
                {quote && (
                  <PaymentMilestones key={order.version} order={order} canWrite={canWrite} decimals={quote.snapshot.currency.decimals}
                    total={quote.history.find((h) => h.revision === (quote.orderRevision ?? quote.revision))?.total ?? quote.snapshot.total}
                    onSave={(plan) => command({ path: 'order/milestones', method: 'PATCH', body: plan })} />
                )}
              </>
            ) : canWrite ? (
              <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
                event.preventDefault();
                void command({ path: 'order', body: { buyerPo: buyerPo.trim() } });
              }}>
                <Field label="Buyer PO reference" htmlFor="order-reference" className="w-64 max-w-full">
                  <Input id="order-reference" value={buyerPo} onChange={(event) => setBuyerPo(event.target.value)} maxLength={120} />
                </Field>
                <Button type="submit" variant="primary" busy={busy}>Confirm sales order</Button>
              </form>
            ) : <p className="text-[13px] text-muted">Pending confirmation</p>}
          </div>
        </Card>
      )}

      {shipment && (
        <>
          <Card id="packing" title="Shipment packing" actions={
            canWrite && shipment.packing && !showPackingForm && (
              <Button type="button" size="sm" disabled={busy} onClick={() => { mutation.reset(); setEditingPacking(true); }}>Edit packing</Button>
            )
          }>
            <div className="space-y-3">
              <ErrorNote error={errorAt('packing')} />
              <p className="font-mono text-xs text-muted">{shipment.number}</p>
              {showPackingForm ? (
                <PackingForm key={shipment.version} lines={enquiry.lines} shipment={shipment} busy={busy}
                  onSave={async (packing) => { if (await command({ path: 'packing', method: 'PATCH', body: packing })) setEditingPacking(false); }}
                  onCancel={shipment.packing ? () => { mutation.reset(); setEditingPacking(false); } : undefined} />
              ) : shipment.packing ? (
                <>
                  {shipment.marks && (
                    <p className="text-[13px]"><span className="text-muted">Marks &amp; Nos. </span>
                      <span className="whitespace-pre-line">{shipment.marks}</span></p>
                  )}
                  <div className="overflow-x-auto rounded-md border border-line">
                    <table className="w-full whitespace-nowrap text-left text-[13px]">
                      <thead className="bg-paper text-xs text-muted">
                        <tr>
                          <th scope="col" className="px-3 py-2">SKU</th>
                          <th scope="col" className="px-3 py-2">Packages</th>
                          <th scope="col" className="px-3 py-2 text-right">Net weight (kg)</th>
                          <th scope="col" className="px-3 py-2 text-right">Gross weight (kg)</th>
                          <th scope="col" className="px-3 py-2 text-right">Volume (m³)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {shipment.packing.map((line) => (
                          <tr key={line.lineId}>
                            <td className="px-3 py-2 font-mono text-xs">{enquiry.lines.find((source) => source.lineId === line.lineId)?.sku}</td>
                            <td className="px-3 py-2 tnum">{fmtAmount(String(line.packages), 0)} {line.packageType}</td>
                            <td className="px-3 py-2 text-right tnum">{fmtQuantity(line.netKg)}</td>
                            <td className="px-3 py-2 text-right tnum">{fmtQuantity(line.grossKg)}</td>
                            <td className="px-3 py-2 text-right tnum">{fmtQuantity(line.cbm)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {shipment.reason && <p className="text-[13px]"><span className="text-muted">Change reason </span>{shipment.reason}</p>}
                </>
              ) : <p className="text-[13px] text-muted">Packing has yet to be recorded.</p>}
            </div>
          </Card>
          <ExportDocuments workspace={{ ...workspace, shipment }} endpoint={endpoint} busy={busy} error={errorAt('documents')}
            canIssue={!showPackingForm && permissions.includes('documents.issue')}
            onIssue={() => void command({ path: 'documents', body: { expectedVersion: shipment.version } })} />
        </>
      )}
      </div>
      {/* Side panel: the commercial conversation around the order, kept in view while working down the chain. */}
      <aside className="space-y-4 xl:sticky xl:top-28" aria-label="Deal, tasks and samples">
        <DealCard id={id} canWrite={canWrite} />
        <RecordTasks subjectType="sales.opportunity" subjectId={id} canWrite={canWrite} />
        <Samples enquiryId={id} lines={enquiry.lines} canWrite={canWrite} />
      </aside>
      </div>
    </div>
  );
}

function DealCard({ id, canWrite }: { id: string; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const path = dealPath(id);
  const deal = useQuery({ queryKey: [path], queryFn: () => api<{ deal: Deal; stages: PipelineBoard['stages'] }>(path) });
  const [editing, setEditing] = useState(false);
  if (deal.isPending) return <Spinner label="Loading deal" />;
  if (!deal.data) return <ErrorNote error={deal.error} />;
  const { deal: current, stages } = deal.data;
  const stage = stages.find((s) => s.id === current.stageId);
  return (
    <Card title="Deal" actions={canWrite && !editing && <Button type="button" size="sm" onClick={() => setEditing(true)}>Edit deal</Button>}>
      {editing ? (
        <DealForm key={current.version} deal={current} stages={stages} onCancel={() => setEditing(false)}
          onSaved={() => { setEditing(false); void queryClient.invalidateQueries({ queryKey: [path] }); void queryClient.invalidateQueries({ queryKey: ['/v1/sales/pipeline'] }); }} />
      ) : (
        <div className="grid grid-cols-2 gap-3 pt-2">
          <DocField label="Stage" value={`${stage?.name ?? '—'} · ${current.probabilityPct}%`} />
          <DocField label="Value" value={current.value && current.currency ? `${current.currency} ${fmtAmount(current.value)}${current.valueSource === 'estimate' ? ' (estimate)' : ''}` : '—'} />
          <DocField label="Next step" value={current.nextStep ? `${current.nextStep}${current.nextStepDue ? ` · due ${fmtDate(current.nextStepDue)}` : ''}` : '—'} />
          <DocField label="Expected close" value={current.expectedClose ? fmtDate(current.expectedClose) : '—'} />
          {current.competitors && <DocField label="Competitors" value={current.competitors} />}
          {current.outcomeReason && <DocField label="Reason" value={current.outcomeReason} />}
        </div>
      )}
    </Card>
  );
}

export default function EnquiryWorkflowPage() {
  const { id } = useParams<{ id: string }>();
  const { data: me, isPending, error } = useMe();
  if (isPending) return <Spinner />;
  if (error) return <ErrorNote error={error} />;
  if (!me?.tenant || !me.permissions.includes('buyers.read') || !me.permissions.includes('products.read')) {
    return <ErrorNote error={new Error('You do not have permission to view enquiries in this workspace.')} />;
  }
  return <Workflow key={`${me.tenant.id}-${id}`} id={id} tenantId={me.tenant.id} permissions={me.permissions} />;
}
