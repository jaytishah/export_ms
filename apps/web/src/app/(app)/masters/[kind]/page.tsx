'use client';
import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { GROUP_LABELS, masterSpec } from '@jahaaz/shared';
import { useCan } from '@/lib/providers';
import { MasterTable } from '@/components/data-table';
import { BuyerBoard } from '@/components/buyer-board';
import { PageHeader } from '@/components/ui';
import { midSentence } from '@/lib/format';

export default function MasterListPage() {
  const { kind } = useParams<{ kind: string }>();
  const spec = masterSpec(kind);
  const can = useCan();
  if (!spec) notFound();
  return (
    <>
      <PageHeader
        eyebrow={<Link href="/masters" className="hover:underline">{GROUP_LABELS[spec.group]}</Link>}
        title={spec.plural}
        actions={can(`${spec.group}.write`) && (
          <>
            {can('imports.run') && <Link href={`/imports?kind=${spec.kind}`} className="inline-flex h-8 items-center rounded-md border border-line bg-white px-3 text-[13px] hover:bg-navy-100/60">Import</Link>}
            <Link href={`/masters/${spec.kind}/new`} className="inline-flex h-8 items-center rounded-md bg-accent-600 px-3 text-[13px] font-medium text-white hover:bg-accent-700">
              New {midSentence(spec.label)} <kbd className="ml-2 rounded bg-accent-700 px-1 font-mono text-[10px]">N</kbd>
            </Link>
          </>
        )}
      />
      {spec.kind === 'buyer' ? <BuyerBoard spec={spec} /> : <MasterTable spec={spec} />}
    </>
  );
}
