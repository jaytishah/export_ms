'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, Empty, ErrorNote, Input, PageHeader, Spinner } from '@/components/ui';
import { api, qs, type ListResponse } from '@/lib/api';
import { useMe } from '@/lib/providers';

export interface Column<T> { header: string; cell: (row: T) => React.ReactNode; numeric?: boolean }

/** Searchable, paged read-only register (quotations, orders). Rows link into the enquiry workflow. */
export function Register<T>({ title, intro, endpoint, searchLabel, placeholder, empty, columns, rowKey, params = {}, embedded = false, perms = ['buyers.read', 'products.read'], actions, emptyHint }: {
  title: string; intro: string; endpoint: string; searchLabel: string; placeholder: string; empty: string;
  columns: Column<T>[]; rowKey: (row: T) => string; params?: Record<string, string>; embedded?: boolean; perms?: string[]; actions?: React.ReactNode;
  /** What to do next when the list is empty (shown only when no search is applied). */
  emptyHint?: React.ReactNode;
}) {
  const { data: me, isPending: mePending, error: meError } = useMe();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const allowed = !!me?.tenant && perms.every((p) => me.permissions.includes(p));
  const list = useQuery({
    queryKey: [endpoint, me?.tenant?.id, params, search, page],
    queryFn: () => api<ListResponse<T>>(`${endpoint}${qs({ ...params, q: search, page })}`),
    enabled: allowed,
  });
  if (mePending) return <Spinner />;
  if (meError) return <ErrorNote error={meError} />;
  if (!allowed) return <ErrorNote error={new Error(`You do not have permission to view ${title.toLowerCase()} in this workspace.`)} />;

  return (
    <div className="max-w-6xl space-y-4">
      {embedded ? <h2 className="text-sm font-semibold">{title}</h2> : <PageHeader title={title} actions={actions}><p className="mt-0.5 text-[13px] text-muted">{intro}</p></PageHeader>}
      <Input className="max-w-xs" aria-label={searchLabel} placeholder={placeholder} maxLength={160} value={search}
        onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      <ErrorNote error={list.error} />
      {list.isPending ? <Spinner /> : list.data && (list.data.rows.length === 0 ? <Card><Empty title={search ? 'Nothing matches this search' : empty}>{!search && emptyHint}</Empty></Card> : (
        <Card flush className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="bg-paper text-xs text-muted">
              <tr>{columns.map((column) => <th key={column.header} scope="col" className={`px-4 py-2 ${column.numeric ? 'text-right' : ''}`}>{column.header}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.data.rows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((column) => <td key={column.header} className={`px-4 py-2.5 align-top ${column.numeric ? 'tnum text-right whitespace-nowrap' : ''}`}>{column.cell(row)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
      {list.data && list.data.total > list.data.pageSize && (
        <div className="flex items-center gap-2 text-[13px] text-muted">
          Page {list.data.page} of {Math.ceil(list.data.total / list.data.pageSize)}
          <Button type="button" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
          <Button type="button" size="sm" disabled={page * list.data.pageSize >= list.data.total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}
