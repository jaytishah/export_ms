'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Badge, Button, Card, Empty, ErrorNote, PageHeader } from '@/components/ui';

interface JobRun { id: string; kind: string; status: string; progress: number; total: number; error: string | null; created_at: string; finished_at: string | null }
interface DeadLetter { id: string; queue: string; job_name: string; error: string; attempts: number; created_at: string }

export default function JobsPage() {
  const qc = useQueryClient();
  const runs = useQuery({ queryKey: ['jobs'], queryFn: () => api<JobRun[]>('/v1/admin/jobs'), refetchInterval: 5000 });
  const dead = useQuery({ queryKey: ['dead'], queryFn: () => api<DeadLetter[]>('/v1/admin/dead-letters') });
  const act = useMutation({
    mutationFn: ({ id, what }: { id: string; what: 'replay' | 'discard' }) => api(`/v1/admin/dead-letters/${id}/${what}`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dead'] }),
  });
  return (
    <>
      <PageHeader title="Background jobs" eyebrow="Imports, deadline checks and event processing" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Failed jobs needing review">
          <ErrorNote error={act.error} />
          {!dead.data?.length ? <Empty title="No failed jobs">Jobs retry automatically five times before they land here.</Empty> : (
            <ul className="divide-y divide-line">
              {dead.data.map((d) => (
                <li key={d.id} className="py-2 text-[13px]">
                  <div className="flex items-center gap-2"><span className="font-mono text-xs">{d.job_name}</span><Badge tone="bad">{d.attempts} attempts</Badge><span className="ml-auto text-xs text-muted">{fmtDateTime(d.created_at)}</span></div>
                  <p className="mt-1 text-xs break-words text-bad">{d.error}</p>
                  <div className="mt-1 flex gap-2">
                    <Button size="sm" onClick={() => act.mutate({ id: d.id, what: 'replay' })}>Retry</Button>
                    <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: d.id, what: 'discard' })}>Discard</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent runs">
          {!runs.data?.length ? <Empty title="No job runs yet" /> : (
            <table className="w-full text-[13px]">
              <tbody>
                {runs.data.map((r) => (
                  <tr key={r.id} className="border-t border-line first:border-0">
                    <td className="py-1.5 font-mono text-xs">{r.kind}</td>
                    <td><Badge tone={r.status === 'done' ? 'ok' : r.status === 'failed' ? 'bad' : 'neutral'}>{r.status}</Badge></td>
                    <td className="tnum text-xs text-muted">{r.progress}/{r.total}</td>
                    <td className="text-xs text-muted">{fmtDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
