'use client';
import Link from 'next/link';
import { GROUP_LABELS, MASTERS, MASTER_KINDS, type MasterGroup, type MasterSpec } from '@jahaaz/shared';
import { useCan } from '@/lib/providers';
import { Badge, PageHeader } from '@/components/ui';

export default function MastersIndex() {
  const can = useCan();
  const groups = Object.keys(GROUP_LABELS) as MasterGroup[];
  return (
    <>
      <PageHeader title="Master data" eyebrow="Entered once, used by every quote, order and document" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.filter((g) => can(`${g}.read`)).map((g) => (
          <section key={g} className="rounded-lg border border-line bg-white p-4">
            <h2 className="mb-2 text-[13px] font-semibold">{GROUP_LABELS[g]}</h2>
            <ul className="space-y-1">
              {MASTER_KINDS.filter((k) => MASTERS[k].group === g).map((k) => {
                const s = MASTERS[k] as MasterSpec;
                return (
                  <li key={k} className="flex items-center justify-between">
                    <Link href={`/masters/${k}`} className="text-[13px] text-accent-700 hover:underline">{s.plural}</Link>
                    {s.global && <Badge>Platform + yours</Badge>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
