'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { childRelations, masterSpec, type MasterSpec } from '@jahaaz/shared';
import { api, qs } from '@/lib/api';
import { fmtDateTime, midSentence } from '@/lib/format';
import { MasterTable } from './data-table';
import { Badge, Button, Empty, ErrorNote, Spinner, Textarea } from './ui';

interface AuditEntry { id: number; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string; actorName: string | null; actorType: string }

const HIDDEN = new Set(['updated_at', 'updated_by', 'version', 'created_at', 'created_by', 'tenant_id', 'id', 'owner_id']);
const show = (v: unknown) => (v == null || v === '' ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Audit trail with field-level before → after (brief rule 9). */
export function Timeline({ spec, id }: { spec: MasterSpec; id: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['audit', spec.kind, id],
    queryFn: () => api<AuditEntry[]>(`/v1/audit/record${qs({ entity: `${spec.schema}.${spec.table}`, id })}`),
  });
  const label = (k: string) => spec.fields.find((f) => f.key === k)?.label ?? k.replace(/_/g, ' ');
  if (isLoading) return <Spinner />;
  if (error) return <ErrorNote error={error} />;
  if (!data?.length) return <Empty title="No history yet" />;
  return (
    <ol className="space-y-3">
      {data.map((e) => {
        const keys = Object.keys({ ...e.before, ...e.after }).filter((k) => !HIDDEN.has(k) && show(e.before?.[k]) !== show(e.after?.[k]));
        return (
          <li key={e.id} className="rounded-md border border-line p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <Badge tone={e.action === 'insert' ? 'accent' : e.action === 'delete' ? 'bad' : 'neutral'}>{e.action === 'insert' ? 'Created' : e.action === 'delete' ? 'Deleted' : 'Changed'}</Badge>
              <span className="font-medium text-ink">{e.actorName ?? (e.actorType === 'system' ? 'System' : 'Unknown')}</span>
              <span className="tnum">{fmtDateTime(e.at)}</span>
            </div>
            {e.action !== 'insert' && keys.length > 0 && (
              <table className="mt-2 text-xs">
                <tbody>
                  {keys.map((k) => (
                    <tr key={k} className="align-top">
                      <th scope="row" className="w-44 py-0.5 pr-3 text-left font-normal text-muted">{label(k)}</th>
                      <td className="max-w-md py-0.5 pr-2 font-mono break-all"><del className="text-bad/80">{show(e.before?.[k])}</del></td>
                      <td className="px-2 py-0.5 text-muted">→</td>
                      <td className="max-w-md py-0.5 font-mono break-all"><ins className="text-ok no-underline">{show(e.after?.[k])}</ins></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function Related({ spec, id }: { spec: MasterSpec; id: string }) {
  const rels = childRelations(spec.kind);
  if (!rels.length) return <Empty title="No related record types" />;
  return (
    <div className="space-y-5">
      {rels.map((r) => {
        const child = masterSpec(r.kind)!;
        return (
          <section key={`${r.kind}.${r.field}`}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13px] font-semibold">{child.plural}</h3>
              <Link className="text-xs text-accent-700 hover:underline" href={`/masters/${r.kind}/new?${r.field}=${id}`}>Add {midSentence(child.label)}</Link>
            </div>
            <MasterTable spec={child} fixedFilter={{ [r.field]: id }} />
          </section>
        );
      })}
    </div>
  );
}

interface Attachment { id: string; fileId: string; filename: string; mime: string; size: number; createdAt: string; by: string | null }

export function Attachments({ subjectType, subjectId }: { subjectType: string; subjectId: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const key = ['attachments', subjectType, subjectId];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => api<Attachment[]>(`/v1/attachments${qs({ subjectType, subjectId })}`) });
  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('subjectType', subjectType);
      fd.append('subjectId', subjectId);
      return api('/v1/files', { method: 'POST', body: fd });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const open = async (fileId: string) => {
    const { url } = await api<{ url: string }>(`/v1/files/${fileId}/url`);
    window.open(url, '_blank', 'noopener');
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <input ref={input} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.docx,.csv"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
        <Button size="sm" onClick={() => input.current?.click()} busy={upload.isPending}><Paperclip className="size-3.5" aria-hidden /> Attach file</Button>
        <span className="text-xs text-muted">PDF, images, XLSX, DOCX or CSV up to 15 MB</span>
      </div>
      <ErrorNote error={upload.error} />
      {isLoading ? <Spinner /> : !data?.length ? <Empty title="No attachments" /> : (
        <ul className="divide-y divide-line rounded-md border border-line">
          {data.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <button className="truncate text-accent-700 hover:underline" onClick={() => open(a.fileId)}>{a.filename}</button>
              <span className="text-xs text-muted tnum">{(a.size / 1024).toFixed(0)} KB · {a.by} · {fmtDateTime(a.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Comment { id: string; body: string; createdAt: string; author: string | null }

export function Comments({ subjectType, subjectId }: { subjectType: string; subjectId: string }) {
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const key = ['comments', subjectType, subjectId];
  const { data } = useQuery({ queryKey: key, queryFn: () => api<Comment[]>(`/v1/comments${qs({ subjectType, subjectId })}`) });
  const add = useMutation({
    mutationFn: () => api('/v1/comments', { method: 'POST', json: { subjectType, subjectId, body, mentions: [] } }),
    onSuccess: () => { setBody(''); qc.invalidateQueries({ queryKey: key }); },
  });
  return (
    <div className="space-y-3">
      {data?.map((c) => (
        <div key={c.id} className="rounded-md border border-line p-3">
          <div className="text-xs text-muted"><span className="font-medium text-ink">{c.author}</span> · {fmtDateTime(c.createdAt)}</div>
          <p className="mt-1 text-[13px] whitespace-pre-wrap">{c.body}</p>
        </div>
      ))}
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <label htmlFor="new-comment" className="sr-only">Add a comment</label>
        <Textarea id="new-comment" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a note for your team" />
        <ErrorNote error={add.error} />
        <Button type="submit" size="sm" variant="primary" busy={add.isPending} disabled={!body.trim()}>Add comment</Button>
      </form>
    </div>
  );
}
