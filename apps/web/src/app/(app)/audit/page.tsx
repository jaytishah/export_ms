'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { MASTERS, MASTER_KINDS, type MasterSpec } from '@jahaaz/shared';
import { api, qs } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { Badge, Card, Empty, PageHeader, Select, Spinner } from '@/components/ui';

interface Entry { id: number; entity: string; entityId: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string; actorType: string; actorName: string | null }

const kindOfTable = (entity: string) => MASTER_KINDS.find((k) => `${(MASTERS[k] as MasterSpec).schema}.${(MASTERS[k] as MasterSpec).table}` === entity);
const SKIP = new Set(['updated_at', 'updated_by', 'version']);

export default function AuditPage() {
  const [entity, setEntity] = useState('');
  const log = useQuery({ queryKey: ['audit-all', entity], queryFn: () => api<Entry[]>(`/v1/audit${qs({ entity })}`) });
  return (
    <>
      <PageHeader title="Audit log" eyebrow="Every change, who made it and when. Entries cannot be edited or deleted." />
      <Card actions={
        <Select aria-label="Record type" className="h-7 w-56" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">All record types</option>
          <option value="sales.opportunity">Buyer enquiries</option>
          <option value="sales.quotation">Quotations</option>
          <option value="ord.sales_order">Sales orders</option>
          <option value="doc.document_revision">Export document revisions</option>
          {MASTER_KINDS.map((k) => { const s = MASTERS[k] as MasterSpec; return <option key={k} value={`${s.schema}.${s.table}`}>{s.plural}</option>; })}
        </Select>
      } title="Latest 100 changes">
        {log.isLoading ? <Spinner /> : !log.data?.length ? <Empty title="No changes recorded" /> : (
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-xs text-muted"><th className="pb-1 font-medium">When</th><th className="font-medium">Who</th><th className="font-medium">Record</th><th className="font-medium">What changed</th></tr></thead>
            <tbody>
              {log.data.map((e) => {
                const kind = kindOfTable(e.entity);
                const record = e.after ?? e.before;
                const enquiryId = e.entity === 'sales.opportunity' ? e.entityId : e.entity === 'sales.quotation' ? record?.opportunity_id : null;
                const changed = e.action === 'update' ? Object.keys({ ...e.before, ...e.after }).filter((k) => !SKIP.has(k) && JSON.stringify(e.before?.[k]) !== JSON.stringify(e.after?.[k])) : [];
                const title = kind ? String((e.after ?? e.before)?.[(MASTERS[kind] as MasterSpec).title] ?? '') : '';
                return (
                  <tr key={e.id} className="border-t border-line align-top">
                    <td className="py-1.5 pr-3 whitespace-nowrap text-muted tnum">{fmtDateTime(e.at)}</td>
                    <td className="pr-3">{e.actorName ?? <span className="text-muted">{e.actorType}</span>}</td>
                    <td className="pr-3">
                      {kind ? <Link href={`/masters/${kind}/${e.entityId}`} className="text-accent-700 hover:underline">{title || MASTERS[kind].label}</Link>
                        : typeof enquiryId === 'string' ? <Link href={`/sales/enquiries/${enquiryId}`} className="text-accent-700 hover:underline">{String(record?.title ?? record?.number ?? e.entity)}</Link>
                        : <span className="font-mono text-xs">{e.entity}</span>}
                    </td>
                    <td>
                      <Badge tone={e.action === 'insert' ? 'accent' : e.action === 'delete' ? 'bad' : 'neutral'}>{e.action}</Badge>{' '}
                      <span className="font-mono text-xs text-muted">{changed.join(', ')}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
