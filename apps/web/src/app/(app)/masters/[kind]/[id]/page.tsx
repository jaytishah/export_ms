'use client';
import * as Tabs from '@radix-ui/react-tabs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { useState } from 'react';
import { GROUP_LABELS, childRelations, masterSpec, type CustomFieldDef } from '@jahaaz/shared';
import { api, qs, type Row } from '@/lib/api';
import { fmtDateTime, midSentence } from '@/lib/format';
import { useCan } from '@/lib/providers';
import { ArchiveDialog, Cell } from '@/components/data-table';
import { RecordForm } from '@/components/record-form';
import { BuyerTrade } from '@/components/buyer-trade';
import { Attachments, Comments, Related, Timeline } from '@/components/record-panels';
import { Badge, Button, Card, DocField, ErrorNote, PageHeader, Spinner } from '@/components/ui';

export default function RecordPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const spec = masterSpec(kind);
  const can = useCan();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const rec = useQuery({ queryKey: ['masters', kind, id], queryFn: () => api<Row>(`/v1/masters/${kind}/${id}`) });
  const defs = useQuery({ queryKey: ['custom-fields', kind], queryFn: () => api<CustomFieldDef[]>(`/v1/custom-fields${qs({ entity: kind })}`) });
  if (!spec) notFound();
  if (rec.isLoading) return <Spinner />;
  if (rec.error || !rec.data) return <ErrorNote error={rec.error} />;

  const r = rec.data;
  const subjectType = `${spec.schema}.${spec.table}`;
  const canWrite = can(`${spec.group}.write`) && !r.is_global;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['masters', kind] });
    qc.invalidateQueries({ queryKey: ['audit', kind, id] });
  };
  const headline = spec.fields.filter((f) => f.list && f.key !== spec.title).slice(0, 6);
  const tabCls = 'border-b-2 border-transparent px-3 py-2 text-[13px] text-muted data-[state=active]:border-accent-600 data-[state=active]:font-medium data-[state=active]:text-ink';

  return (
    <>
      <PageHeader
        eyebrow={<><Link href="/masters" className="hover:underline">{GROUP_LABELS[spec.group]}</Link> / <Link href={`/masters/${kind}`} className="hover:underline">{spec.plural}</Link></>}
        title={String(r[spec.title] ?? spec.label)}
        actions={
          <>
            {r.is_global ? <Badge>Platform reference data</Badge> : r.archived_at ? <Badge tone="warn">Archived</Badge> : <Badge tone="accent">Active</Badge>}
            {canWrite && !editing && !r.archived_at && <Button variant="primary" onClick={() => setEditing(true)}>Edit</Button>}
            {canWrite && !r.archived_at && <Button onClick={() => setArchiveOpen(true)}>Archive</Button>}
            {canWrite && r.archived_at && (
              <Button onClick={async () => { await api(`/v1/masters/${kind}/${id}/restore`, { method: 'POST' }); refresh(); }}>Restore</Button>
            )}
          </>
        }
      />
      {/* Key facts as boxed document fields: the same facts every downstream document will print. */}
      <div className="mb-4 grid grid-cols-2 gap-x-3 gap-y-4 pt-1 md:grid-cols-3 xl:grid-cols-6">
        {headline.map((f) => <DocField key={f.key} label={f.label} value={<Cell f={f} row={r} />} />)}
      </div>
      <Tabs.Root defaultValue="details">
        <Tabs.List className="mb-3 flex gap-1 border-b border-line" aria-label="Record sections">
          <Tabs.Trigger value="details" className={tabCls}>Details</Tabs.Trigger>
          {kind === 'buyer' && <Tabs.Trigger value="trade" className={tabCls}>Trade</Tabs.Trigger>}
          <Tabs.Trigger value="timeline" className={tabCls}>Timeline</Tabs.Trigger>
          {childRelations(kind).length > 0 && <Tabs.Trigger value="related" className={tabCls}>Related</Tabs.Trigger>}
          {!r.is_global && <Tabs.Trigger value="files" className={tabCls}>Attachments</Tabs.Trigger>}
          {!r.is_global && <Tabs.Trigger value="comments" className={tabCls}>Comments</Tabs.Trigger>}
        </Tabs.List>
        <Tabs.Content value="details">
          <Card>
            {editing ? (
              <RecordForm key={r.version} spec={spec} record={r} customDefs={defs.data ?? []}
                onSaved={() => { setEditing(false); refresh(); }} onCancel={() => setEditing(false)} />
            ) : (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
                {spec.fields.map((f) => (
                  <div key={f.key} className={f.type === 'textarea' || f.type === 'json' ? 'md:col-span-2' : undefined}>
                    <dt className="text-xs text-muted">{f.label}</dt>
                    <dd className="mt-0.5 text-[13px] break-words whitespace-pre-wrap">
                      {f.type === 'json' ? <pre className="font-mono text-xs">{JSON.stringify(r[f.key], null, 2)}</pre> : <Cell f={f} row={r} />}
                    </dd>
                  </div>
                ))}
                {(defs.data ?? []).map((d) => (
                  <div key={d.key}>
                    <dt className="text-xs text-muted">{d.label}</dt>
                    <dd className="mt-0.5 text-[13px]">{String(r.custom?.[d.key] ?? '—')}</dd>
                  </div>
                ))}
                {!!r.archived_at && (
                  <div className="md:col-span-2">
                    <dt className="text-xs text-muted">Archived</dt>
                    <dd className="mt-0.5 text-[13px]">{fmtDateTime(r.archived_at)} · {String(r.archive_reason ?? '')}</dd>
                  </div>
                )}
              </dl>
            )}
          </Card>
        </Tabs.Content>
        {kind === 'buyer' && <Tabs.Content value="trade"><BuyerTrade buyerId={id} /></Tabs.Content>}
        <Tabs.Content value="timeline"><Card><Timeline spec={spec} id={id} /></Card></Tabs.Content>
        <Tabs.Content value="related"><Related spec={spec} id={id} /></Tabs.Content>
        <Tabs.Content value="files"><Card><Attachments subjectType={subjectType} subjectId={id} /></Card></Tabs.Content>
        <Tabs.Content value="comments"><Card><Comments subjectType={subjectType} subjectId={id} /></Card></Tabs.Content>
      </Tabs.Root>
      <ArchiveDialog open={archiveOpen} onOpenChange={setArchiveOpen} label={midSentence(spec.label)}
        onConfirm={async (reason) => { await api(`/v1/masters/${kind}/${id}/archive`, { method: 'POST', json: { reason } }); refresh(); }} />
    </>
  );
}
