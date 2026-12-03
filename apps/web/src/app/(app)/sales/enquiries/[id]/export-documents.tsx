'use client';

import { EXPORT_DOCUMENT_LABELS, type PackingChange, type TradeWorkspace } from '@jahaaz/shared';
import { Badge, Button, Card, ErrorNote, Spinner } from '@/components/ui';
import { fmtAmount, fmtDate, midSentence } from '@/lib/format';

const changeLabels: Record<string, string> = {
  packageType: 'Package type', packages: 'Packages', netKg: 'Net weight (kg)', grossKg: 'Gross weight (kg)', cbm: 'Volume (m³)',
};

export function documentJobPending(status?: string) {
  return status === 'queued' || status === 'running';
}

function Changes({ changes, lines }: { changes: PackingChange[]; lines: TradeWorkspace['enquiry']['lines'] }) {
  return (
    <ul className="mt-1 space-y-1 text-xs text-muted">
      {changes.map(({ lineId, field, before, after }) => (
        <li key={`${lineId}-${field}`} className="tnum">
          {lines.find((line) => line.lineId === lineId)?.sku} · {changeLabels[field] ?? field}: {' '}
          <span className="line-through">{field === 'packageType' ? before : fmtAmount(before, 6).replace(/\.?0+$/, '')}</span>
          {' → '}
          <span className="font-medium text-ink">{field === 'packageType' ? after : fmtAmount(after, 6).replace(/\.?0+$/, '')}</span>
        </li>
      ))}
    </ul>
  );
}

export function ExportDocuments({ workspace, endpoint, canIssue, busy, error, onIssue }: {
  workspace: TradeWorkspace & { shipment: NonNullable<TradeWorkspace['shipment']> };
  endpoint: string;
  canIssue: boolean;
  busy: boolean;
  error: unknown;
  onIssue: () => void;
}) {
  const { shipment, documents, enquiry } = workspace;
  const pending = documentJobPending(shipment.issueJob?.status);
  const groups = Object.entries(EXPORT_DOCUMENT_LABELS).map(([kind, label]) => ({
    kind, label, revisions: documents.filter((document) => document.kind === kind).sort((a, b) => b.revision - a.revision),
  }));
  const outOfSync = groups.some(({ revisions }) => revisions.length > 0 && revisions[0]!.sourceVersion !== shipment.version);
  const issued = groups.every(({ revisions }) => revisions[0]?.sourceVersion === shipment.version);
  return (
    <Card id="documents" title="Export documents" actions={
      <>{outOfSync && <Badge tone="warn">Out of sync</Badge>}{issued && <Badge tone="ok">Issued</Badge>}</>
    }>
      <div className="space-y-3">
        <ErrorNote error={error} />
        {shipment.issueJob?.status === 'failed' && <ErrorNote error={new Error(shipment.issueJob.error ?? 'Document generation failed')} />}
        {pending && <Spinner label="Generating documents" />}
        {!documents.length && !pending && <p className="text-[13px] text-muted">{shipment.packing ? 'No documents issued yet.' : 'Save packing to issue the commercial invoice and packing list.'}</p>}
        {outOfSync && (
          <div className="rounded-md border border-warn/30 bg-paper px-3 py-2">
            <p className="text-[13px] font-medium">{shipment.reason === 'Order amended' ? 'The order was amended since issuance' : shipment.reason === 'Order terms changed' ? 'Order terms changed since issuance' : 'Packing has changed since issuance'}</p>
            <Changes changes={workspace.pendingPackingChanges} lines={enquiry.lines} />
          </div>
        )}
        {documents.length > 0 && (
          <div className="grid gap-3 xl:grid-cols-2">
            {groups.map(({ kind, label, revisions }) => (
              <section key={kind} className="rounded-md border border-line p-3">
                <h3 className="text-[13px] font-semibold">{label}</h3>
                {revisions.length ? (
                  <ul className="mt-1 divide-y divide-line">
                    {revisions.map((document) => (
                      <li key={document.id} className="py-2 first:pt-1 last:pb-0">
                        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                          <div>
                            <p className="font-mono text-xs">{document.number} · Revision {document.revision}</p>
                            <p className="text-xs text-muted">Issued {fmtDate(document.issuedAt)}</p>
                          </div>
                          <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/documents/${document.id}/pdf`}
                            aria-label={`Download ${midSentence(label)} revision ${document.revision}`}>Download PDF</a>
                          {document.kind === 'commercial_invoice' && (
                            <a className="text-[13px] font-medium text-accent-700 hover:underline" href={`/api${endpoint}/documents/${document.id}/combined.pdf`}
                              aria-label={`Download invoice-cum-packing list revision ${document.revision}`}>Invoice-cum-packing list</a>
                          )}
                        </div>
                        {document.changes.length > 0 && <Changes changes={document.changes} lines={enquiry.lines} />}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-1 text-xs text-muted">Awaiting issuance</p>}
              </section>
            ))}
          </div>
        )}
        {canIssue && shipment.packing && !issued && !pending && (
          <Button type="button" variant="primary" onClick={onIssue} disabled={busy}>{outOfSync ? 'Reissue documents' : 'Issue documents'}</Button>
        )}
      </div>
    </Card>
  );
}
