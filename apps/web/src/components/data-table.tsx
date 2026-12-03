'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Field, MasterSpec } from '@jahaaz/shared';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtAmount, fmtDate, midSentence } from '@/lib/format';
import { useCan } from '@/lib/providers';
import { Badge, Button, Dialog, Empty, ErrorNote, Field as FormField, Input, Select, Spinner, Textarea } from './ui';

export function Cell({ f, row }: { f: Field; row: Row }) {
  const v = row[f.key];
  if (v == null || v === '') return <span className="text-navy-300">—</span>;
  switch (f.type) {
    case 'ref': return <>{row._refs?.[f.key] ?? '—'}</>;
    case 'bool': return v ? <Badge tone="accent">Yes</Badge> : <span className="text-muted">No</span>;
    case 'decimal': return <span className="tnum font-mono">{fmtAmount(v, f.scale ?? 2)}</span>;
    case 'date': return <span className="tnum">{fmtDate(v as string)}</span>;
    case 'tags': return <>{(v as string[]).map((t) => <Badge key={t} className="mr-1">{t}</Badge>)}</>;
    case 'select': return <>{String(v).replace(/_/g, ' ')}</>;
    default: return f.upper || f.key.includes('code') ? <span className="font-mono">{String(v)}</span> : <>{String(v)}</>;
  }
}

interface SavedView { id: string; name: string; state: Record<string, unknown> }

/** Server-paged list for a master: search, select filters, sort, saved views, bulk archive, CSV export. */
export function MasterTable({ spec, fixedFilter }: { spec: MasterSpec; fixedFilter?: Record<string, string> }) {
  const router = useRouter();
  const can = useCan();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [sorting, setSorting] = useState<SortingState>([]);
  const [page, setPage] = useState(1);
  const [archived, setArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const embedded = !!fixedFilter;

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(q); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  // "/" focuses search, "n" opens a new record (when not typing).
  useEffect(() => {
    if (embedded) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]');
      if (typing || e.metaKey || e.ctrlKey) return;
      if (e.key === '/') { e.preventDefault(); search.current?.focus(); }
      if (e.key === 'n' && can(`${spec.group}.write`)) router.push(`/masters/${spec.kind}/new`);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [embedded, spec, can, router]);

  const params = {
    q: debounced, page, pageSize: 50, archived: archived ? '1' : undefined,
    sort: sorting[0]?.id, order: sorting[0]?.desc ? 'desc' : undefined,
    ...Object.fromEntries(Object.entries({ ...filters, ...fixedFilter }).map(([k, v]) => [`f.${k}`, v])),
  };
  const list = useQuery({
    queryKey: ['masters', spec.kind, params],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/${spec.kind}${qs(params)}`),
    placeholderData: (p) => p,
  });
  const views = useQuery({
    queryKey: ['views', spec.kind], enabled: !embedded,
    queryFn: () => api<SavedView[]>(`/v1/saved-views${qs({ entity: spec.kind })}`),
  });

  const columns = useMemo<ColumnDef<Row>[]>(() => {
    const listFields = spec.fields.filter((f) => f.list && !(fixedFilter && f.key in fixedFilter));
    return [
      {
        id: '_select', enableSorting: false,
        header: () => <span className="sr-only">Select</span>,
        cell: ({ row }) => (
          <input type="checkbox" className="size-3.5 accent-accent-600" aria-label="Select row" checked={selected.has(row.original.id)} disabled={!!row.original.is_global}
            onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(row.original.id); else n.delete(row.original.id); return n; })} />
        ),
      },
      ...listFields.map<ColumnDef<Row>>((f, i) => ({
        id: f.key, header: f.label, enableSorting: f.type !== 'tags' && f.type !== 'ref',
        cell: ({ row }) => i === 0
          ? <Link className="font-medium text-accent-700 hover:underline" href={`/masters/${spec.kind}/${row.original.id}`}><Cell f={f} row={row.original} /></Link>
          : <Cell f={f} row={row.original} />,
      })),
      {
        id: '_origin', enableSorting: false, header: '',
        cell: ({ row }) => row.original.is_global ? <Badge tone="neutral">Platform</Badge> : row.original.archived_at ? <Badge tone="warn">Archived</Badge> : null,
      },
    ];
  }, [spec, fixedFilter, selected]);

  const table = useReactTable({
    data: list.data?.rows ?? [], columns, manualSorting: true, state: { sorting },
    onSortingChange: (s) => { setSorting(s); setPage(1); }, getCoreRowModel: getCoreRowModel(),
  });

  const selectFilters = spec.fields.filter((f) => f.type === 'select' && f.list && !(fixedFilter && f.key in fixedFilter));
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 50));
  const exportHref = `/api/v1/masters/${spec.kind}/export.csv${qs({ q: debounced, ...Object.fromEntries(Object.entries(filters).map(([k, v]) => [`f.${k}`, v])) })}`;

  const applyView = (v: SavedView) => {
    const s = v.state as { q?: string; filters?: Record<string, string>; sorting?: SortingState };
    setQ(s.q ?? ''); setFilters(s.filters ?? {}); setSorting(s.sorting ?? []); setPage(1);
  };
  const saveView = useMutation({
    mutationFn: (name: string) => api('/v1/saved-views', { method: 'POST', json: { entityType: spec.kind, name, state: { q, filters, sorting }, isShared: false } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['views', spec.kind] }),
  });

  return (
    <div className="rounded-lg border border-line bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
        <Input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${midSentence(spec.plural)}  ( / )`} className="w-64" aria-label={`Search ${spec.plural}`} />
        {selectFilters.map((f) => (
          <Select key={f.key} aria-label={`Filter by ${f.label}`} className="w-40" value={filters[f.key] ?? ''}
            onChange={(e) => { setFilters((x) => { const n = { ...x }; if (e.target.value) n[f.key] = e.target.value; else delete n[f.key]; return n; }); setPage(1); }}>
            <option value="">{f.label}: all</option>
            {f.options!.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
          </Select>
        ))}
        {!embedded && (
          <>
            <Select aria-label="Saved views" className="w-44" value="" onChange={(e) => { const v = views.data?.find((x) => x.id === e.target.value); if (v) applyView(v); }}>
              <option value="">Saved views…</option>
              {views.data?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
            <Button size="sm" variant="ghost" onClick={() => setViewOpen(true)}>Save view</Button>
          </>
        )}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" className="accent-accent-600" checked={archived} onChange={(e) => { setArchived(e.target.checked); setPage(1); }} /> Archived
        </label>
        {selected.size > 0 && <Button size="sm" variant="secondary" onClick={() => setBulkOpen(true)}>Archive {selected.size}</Button>}
        {can('export.csv') && <a className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2.5 text-xs hover:bg-paper" href={exportHref}><Download className="size-3.5" aria-hidden /> CSV</a>}
      </div>
      {list.isLoading ? <Spinner /> : list.error ? <div className="p-3"><ErrorNote error={list.error} /></div> : !total ? (
        <Empty title={debounced || Object.keys(filters).length ? `No ${midSentence(spec.plural)} match these filters` : `No ${midSentence(spec.plural)} yet`}>
          {can(`${spec.group}.write`) && !embedded && <Link className="text-accent-700 hover:underline" href={`/masters/${spec.kind}/new`}>Add the first {midSentence(spec.label)}</Link>}
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead className="bg-paper">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => (
                    <th key={h.id} scope="col" className="border-b border-line px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-muted"
                      aria-sort={h.column.getIsSorted() ? (h.column.getIsSorted() === 'desc' ? 'descending' : 'ascending') : undefined}>
                      {h.column.getCanSort() ? (
                        <button className="inline-flex items-center gap-1 hover:text-ink" onClick={h.column.getToggleSortingHandler()}>
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {h.column.getIsSorted() === 'asc' ? <ArrowUp className="size-3" /> : h.column.getIsSorted() === 'desc' ? <ArrowDown className="size-3" /> : null}
                        </button>
                      ) : flexRender(h.column.columnDef.header, h.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((r) => (
                <tr key={r.id} className="border-b border-line transition-colors last:border-0 hover:bg-navy-100/60">
                  {r.getVisibleCells().map((c) => <td key={c.id} className="max-w-72 truncate px-3 py-1.5">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > 0 && (
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-xs text-muted">
          <span className="tnum">{total} {total === 1 ? midSentence(spec.label) : midSentence(spec.plural)}</span>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span className="tnum">Page {page} of {pages}</span>
              <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </div>
      )}
      <Dialog open={viewOpen} onOpenChange={setViewOpen} title="Save this view">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); await saveView.mutateAsync(viewName); setViewName(''); setViewOpen(false); }}>
          <p className="text-[13px] text-muted">Saves the current search, filters and sort order for you.</p>
          <FormField label="View name" htmlFor="view-name" required>
            <Input id="view-name" value={viewName} onChange={(e) => setViewName(e.target.value)} required maxLength={80} />
          </FormField>
          <ErrorNote error={saveView.error} />
          <Button type="submit" variant="primary" busy={saveView.isPending} disabled={!viewName.trim()}>Save view</Button>
        </form>
      </Dialog>
      <BulkArchive open={bulkOpen} onOpenChange={setBulkOpen} spec={spec} ids={[...selected]} onDone={() => { setSelected(new Set()); qc.invalidateQueries({ queryKey: ['masters', spec.kind] }); }} />
    </div>
  );
}

export function ArchiveDialog({ open, onOpenChange, label, onConfirm }: { open: boolean; onOpenChange: (o: boolean) => void; label: string; onConfirm: (reason: string) => Promise<unknown> }) {
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => onConfirm(reason), onSuccess: () => { setReason(''); onOpenChange(false); } });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={`Archive ${label}`}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <p className="text-[13px] text-muted">Archived records stay in history and can be restored. Records used by transactions are never deleted.</p>
        <FormField label="Reason" htmlFor="archive-reason" required>
          <Textarea id="archive-reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} required />
        </FormField>
        <ErrorNote error={m.error} />
        <Button type="submit" variant="danger" busy={m.isPending} disabled={reason.trim().length < 3}>Archive</Button>
      </form>
    </Dialog>
  );
}

function BulkArchive({ open, onOpenChange, spec, ids, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; spec: MasterSpec; ids: string[]; onDone: () => void }) {
  return (
    <ArchiveDialog open={open} onOpenChange={onOpenChange} label={`${ids.length} ${ids.length === 1 ? midSentence(spec.label) : midSentence(spec.plural)}`}
      onConfirm={async (reason) => {
        for (const id of ids) await api(`/v1/masters/${spec.kind}/${id}/archive`, { method: 'POST', json: { reason } });
        onDone();
      }} />
  );
}
