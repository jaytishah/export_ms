'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { notFound, useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { masterSpec, type CustomFieldDef } from '@jahaaz/shared';
import { api, qs } from '@/lib/api';
import { RecordForm } from '@/components/record-form';
import { Card, PageHeader, Spinner } from '@/components/ui';
import { midSentence } from '@/lib/format';

function NewRecord() {
  const { kind } = useParams<{ kind: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const spec = masterSpec(kind);
  const defs = useQuery({ queryKey: ['custom-fields', kind], queryFn: () => api<CustomFieldDef[]>(`/v1/custom-fields${qs({ entity: kind })}`) });
  if (!spec) notFound();
  // Prefill ref fields from the URL, e.g. ?buyer_id=… when adding an address from a buyer.
  const preset = Object.fromEntries(spec.fields.filter((f) => params.get(f.key)).map((f) => [f.key, params.get(f.key)!]));
  return (
    <>
      <PageHeader eyebrow={<Link href={`/masters/${kind}`} className="hover:underline">{spec.plural}</Link>} title={`New ${midSentence(spec.label)}`} />
      <Card>
        {defs.isLoading ? <Spinner /> : (
          <RecordForm spec={spec} preset={preset} customDefs={defs.data ?? []}
            onSaved={(id) => { qc.invalidateQueries({ queryKey: ['masters', kind] }); router.push(`/masters/${kind}/${id}`); }}
            onCancel={() => router.back()} />
        )}
      </Card>
    </>
  );
}

export default function NewRecordPage() {
  return <Suspense><NewRecord /></Suspense>;
}
