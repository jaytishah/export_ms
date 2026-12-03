'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { masterSpec } from '@jahaaz/shared';
import { api, qs } from '@/lib/api';
import { Badge, Button, Card, DocField, ErrorNote, PageHeader, Select, Spinner, Working } from '@/components/ui';
import { midSentence } from '@/lib/format';

interface ImportJob { id: string; entity_type: string; status: string; headers: string[]; mapping: Record<string, string>; counts: Record<string, unknown> }
interface ImportRow { id: string; row_no: number; raw: Record<string, string>; action: string | null; errors: Record<string, string> | null; status: string }

export default function ImportJobPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const job = useQuery({
    queryKey: ['import', id],
    queryFn: () => api<ImportJob>(`/v1/imports/${id}`),
    refetchInterval: (q) => (['committing', 'rolling_back'].includes(q.state.data?.status ?? '') ? 1500 : false),
  });
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [show, setShow] = useState<'reject' | 'create' | 'update'>('reject');
  useEffect(() => { if (job.data) setMapping(job.data.mapping); }, [job.data?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useQuery({
    queryKey: ['import-rows', id, show, job.data?.status],
    queryFn: () => api<ImportRow[]>(`/v1/imports/${id}/rows${qs({ action: show })}`),
    enabled: !!job.data && job.data.status !== 'mapping',
  });
  const act = useMutation({
    mutationFn: (what: 'preview' | 'commit' | 'rollback') => api(`/v1/imports/${id}/${what}`, { method: 'POST', json: what === 'preview' ? { mapping } : {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['import', id] }),
  });
  if (!job.data) return <Spinner />;
  const j = job.data;
  const spec = masterSpec(j.entity_type)!;
  const c = j.counts as { rows?: number; create?: number; update?: number; reject?: number; result?: Record<string, number>; rollback?: Record<string, number> };
  const editable = j.status === 'mapping' || j.status === 'preview';

  return (
    <>
      <PageHeader eyebrow={<Link href="/imports" className="hover:underline">Imports</Link>} title={`Import ${midSentence(spec.plural)}`}
        actions={<Badge tone={j.status === 'committed' ? 'ok' : 'neutral'}>{j.status.replace(/_/g, ' ')}</Badge>} />
      <div className="mb-4 grid grid-cols-2 gap-3 pt-1 md:grid-cols-5">
        <DocField label="Rows" value={String(c.rows ?? 0)} />
        <DocField label="New" value={String(c.create ?? '—')} />
        <DocField label="Updates" value={String(c.update ?? '—')} />
        <DocField label="Rejected" value={String(c.reject ?? '—')} />
        <DocField label="Result" value={c.rollback ? `reverted ${c.rollback.reverted}, kept ${(c.rollback.kept_changed ?? 0) + (c.rollback.kept_in_use ?? 0)}` : c.result ? Object.entries(c.result).map(([k, v]) => `${k} ${v}`).join(', ') : '—'} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="1. Match columns to fields">
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-xs text-muted"><th className="pb-1 font-medium">Column in your file</th><th className="font-medium">Field</th></tr></thead>
            <tbody>
              {j.headers.map((h) => (
                <tr key={h} className="border-t border-line">
                  <td className="py-1.5 font-mono text-xs">{h}</td>
                  <td>
                    <Select aria-label={`Field for ${h}`} disabled={!editable} value={mapping[h] ?? ''}
                      onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value) n[h] = e.target.value; else delete n[h]; return n; })}>
                      <option value="">Ignore this column</option>
                      {spec.fields.map((f) => <option key={f.key} value={f.key}>{f.label}{f.required ? ' *' : ''}</option>)}
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">Rows matching an existing {midSentence(spec.label)} on {spec.unique?.[0]?.join(' + ') ?? 'its key'} are updated instead of duplicated.</p>
        </Card>
        <Card title="2. Check and commit">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {editable && <Button variant={j.status === 'preview' ? 'secondary' : 'primary'} busy={act.isPending && act.variables === 'preview'} onClick={() => act.mutate('preview')}>Check rows</Button>}
              {j.status === 'preview' && <Button variant="primary" busy={act.isPending && act.variables === 'commit'} onClick={() => act.mutate('commit')}>Import {Number(c.create ?? 0) + Number(c.update ?? 0)} rows</Button>}
              {j.status === 'committed' && <Button busy={act.isPending} onClick={() => act.mutate('rollback')}>Roll back this import</Button>}
              {['committing', 'rolling_back'].includes(j.status) && <Working label="Working in the background" />}
            </div>
            <ErrorNote error={act.error} />
            {j.status === 'committed' && <p className="text-xs text-muted">Rolling back removes records this import created and restores ones it updated. Records someone has changed since are kept.</p>}
            {j.status !== 'mapping' && (
              <>
                <div className="flex gap-1" role="tablist" aria-label="Rows to show">
                  {(['reject', 'create', 'update'] as const).map((a) => (
                    <Button key={a} size="sm" variant={show === a ? 'primary' : 'ghost'} role="tab" aria-selected={show === a} onClick={() => setShow(a)}>
                      {a === 'reject' ? 'Rejected' : a === 'create' ? 'New' : 'Updates'}
                    </Button>
                  ))}
                </div>
                <ul className="max-h-96 divide-y divide-line overflow-auto rounded-md border border-line">
                  {!rows.data?.length && <li className="p-3 text-[13px] text-muted">No rows in this group.</li>}
                  {rows.data?.map((r) => (
                    <li key={r.id} className="p-2 text-xs">
                      <div className="flex gap-2"><span className="font-mono text-muted">Row {r.row_no}</span><span className="truncate">{Object.values(r.raw).slice(0, 3).join(' · ')}</span><Badge className="ml-auto">{r.status}</Badge></div>
                      {r.errors && Object.entries(r.errors).map(([k, m]) => <div key={k} className="text-bad">{spec.fields.find((f) => f.key === k)?.label ?? k}: {m}</div>)}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
