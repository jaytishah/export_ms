'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { MASTERS, MASTER_KINDS, masterSpec, type MasterSpec } from '@jahaaz/shared';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useCan } from '@/lib/providers';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, PageHeader, Select } from '@/components/ui';

interface ImportJob { id: string; entity_type: string; status: string; counts: Record<string, unknown>; created_at: string }

function Imports() {
  const router = useRouter();
  const can = useCan();
  const [kind, setKind] = useState(useSearchParams().get('kind') ?? 'buyer');
  const [file, setFile] = useState<File | null>(null);
  const jobs = useQuery({ queryKey: ['imports'], queryFn: () => api<ImportJob[]>('/v1/imports') });
  const upload = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('entityType', kind);
      fd.append('file', file!);
      return api<ImportJob>('/v1/imports', { method: 'POST', body: fd });
    },
    onSuccess: (j) => router.push(`/imports/${j.id}`),
  });
  const writable = MASTER_KINDS.filter((k) => !(MASTERS[k] as MasterSpec).global && can(`${MASTERS[k].group}.write`));
  const spec = masterSpec(kind);
  const template = spec ? `data:text/csv;charset=utf-8,${encodeURIComponent(spec.fields.map((f) => f.label).join(','))}` : '#';

  return (
    <>
      <PageHeader title="Imports" eyebrow="Bring existing buyers, products and partners in from CSV or Excel" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="New import">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); upload.mutate(); }}>
            <Field label="What are you importing?" htmlFor="kind">
              <Select id="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                {writable.map((k) => <option key={k} value={k}>{MASTERS[k].plural}</option>)}
              </Select>
            </Field>
            <Field label="File" htmlFor="file" help="CSV or XLSX, first row as headers, up to 5,000 rows">
              <Input id="file" type="file" accept=".csv,.xlsx" className="py-1" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
            </Field>
            <a href={template} download={`${kind}-template.csv`} className="block text-xs text-accent-700 hover:underline">Download a template with the expected headers</a>
            <ErrorNote error={upload.error} />
            <Button type="submit" variant="primary" busy={upload.isPending} disabled={!file}>Upload and map columns</Button>
          </form>
        </Card>
        <Card title="Recent imports" className="lg:col-span-2">
          {!jobs.data?.length ? <Empty title="No imports yet" /> : (
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1 font-medium">Type</th><th className="font-medium">Status</th><th className="font-medium">Rows</th><th className="font-medium">Started</th></tr></thead>
              <tbody>
                {jobs.data.map((j) => (
                  <tr key={j.id} className="border-t border-line">
                    <td className="py-1.5"><Link href={`/imports/${j.id}`} className="text-accent-700 hover:underline">{masterSpec(j.entity_type)?.plural}</Link></td>
                    <td><Badge tone={j.status === 'committed' ? 'ok' : j.status === 'rolled_back' ? 'warn' : 'neutral'}>{j.status.replace(/_/g, ' ')}</Badge></td>
                    <td className="tnum">{String(j.counts.rows ?? '')}</td>
                    <td className="text-muted">{fmtDateTime(j.created_at)}</td>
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

export default function ImportsPage() {
  return <Suspense><Imports /></Suspense>;
}
