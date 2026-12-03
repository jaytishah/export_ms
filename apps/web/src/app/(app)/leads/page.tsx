'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileSpreadsheet, Globe, Zap, Handshake, Mail, Megaphone, MessageCircle, PenLine, Plus, Search, Store, Ticket, Upload, X, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  LEAD_SOURCES, LEAD_SOURCE_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS,
  type LeadList, type LeadRow, type LeadSource, type LeadStatus,
} from '@jahaaz/shared';
import { Badge, Button, Dialog, ErrorNote, Field, Input, Select, Spinner, cx } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { Automations } from './automations';

const SOURCE_ICON: Record<LeadSource, LucideIcon> = {
  website: Globe, email: Mail, whatsapp: MessageCircle, indiamart: Store, alibaba: Store, tradeindia: Store, trade_fair: Ticket,
  referral: Handshake, ads: Megaphone, csv: FileSpreadsheet, manual: PenLine,
};
const STATUS_TONE: Record<LeadStatus, 'neutral' | 'accent' | 'ok' | 'warn'> = { new: 'accent', contacted: 'neutral', qualified: 'ok', converted: 'ok', lost: 'warn' };
const GRADE_TONE = { A: 'bg-accent-700 text-white', B: 'bg-accent-50 text-accent-800', C: 'bg-navy-100 text-navy-800', D: 'bg-paper text-muted border border-line' } as const;
const AVATAR = ['#1f4fa8', '#39404f', '#6a4cf0', '#9a6400', '#17804a', '#b8322a'];

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const avatarColor = (name: string) => AVATAR[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % AVATAR.length]!;
function ago(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

function Avatar({ name, size = 'sm' }: { name: string; size?: 'sm' | 'lg' }) {
  return (
    <span aria-hidden className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', size === 'lg' ? 'size-11 text-sm' : 'size-8 text-[11px]')}
      style={{ background: avatarColor(name) }}>{initials(name)}</span>
  );
}

type Filter = { kind: 'all' } | { kind: 'status'; value: LeadStatus } | { kind: 'source'; value: LeadSource };

/** Left rail: smart lists by stage and by channel, with live counts. */
function Lists({ data, filter, setFilter }: { data?: LeadList; filter: Filter; setFilter: (f: Filter) => void }) {
  const item = (f: Filter, label: string, count: number, Icon?: LucideIcon) => {
    const active = JSON.stringify(f) === JSON.stringify(filter);
    return (
      <li key={label}>
        <button type="button" onClick={() => setFilter(f)} aria-current={active ? 'true' : undefined}
          className={cx('flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px]', active ? 'bg-accent-50 font-medium text-accent-800' : 'text-ink hover:bg-paper')}>
          {Icon && <Icon className="size-3.5 shrink-0 text-muted" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{label}</span>
          <span className="tnum text-xs text-muted">{count}</span>
        </button>
      </li>
    );
  };
  return (
    <nav aria-label="Lead lists" className="space-y-5">
      <ul>{item({ kind: 'all' }, 'All leads', data?.total ?? 0)}</ul>
      <div>
        <h3 className="px-2.5 pb-1 font-mono text-[10px] tracking-[0.08em] text-muted uppercase">Stage</h3>
        <ul>{LEAD_STATUSES.map((s) => item({ kind: 'status', value: s }, LEAD_STATUS_LABELS[s], data?.byStatus[s] ?? 0))}</ul>
      </div>
      <div>
        <h3 className="px-2.5 pb-1 font-mono text-[10px] tracking-[0.08em] text-muted uppercase">Source</h3>
        <ul>{LEAD_SOURCES.map((s) => item({ kind: 'source', value: s }, LEAD_SOURCE_LABELS[s], data?.bySource[s] ?? 0, SOURCE_ICON[s]))}</ul>
      </div>
    </nav>
  );
}

function Detail({ lead, onClose, canWrite }: { lead: LeadRow; onClose: () => void; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [countryId, setCountryId] = useState('');
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['leads'] });
  const save = useMutation({ mutationFn: (body: object) => api(`/v1/leads/${lead.id}`, { method: 'PATCH', json: { version: lead.version, ...body } }), onSuccess: async () => { setNote(''); await refresh(); } });
  const countries = useQuery({ queryKey: ['countries'], queryFn: () => api<ListResponse<Row>>(`/v1/masters/country${qs({ pageSize: 300 })}`), enabled: canWrite && !lead.buyerId });
  const convert = useMutation({ mutationFn: () => api<{ buyerId: string }>(`/v1/leads/${lead.id}/convert`, { method: 'POST', json: { countryId } }), onSuccess: refresh });
  const Icon = SOURCE_ICON[lead.source];
  const wa = lead.phone?.replace(/[^\d]/g, '');
  const suggested = countries.data?.rows.find((c) => c.code === lead.country);

  return (
    <aside aria-label={`Lead ${lead.name}`} className="flex h-full min-w-0 flex-col border-l border-line bg-white">
      <header className="flex items-start gap-3 border-b border-line p-4">
        <Avatar name={lead.name} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg font-semibold">{lead.name}</h2>
          <p className="truncate text-[13px] text-muted">{lead.company ?? 'No company given'}{lead.country ? ` · ${lead.country}` : ''}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={STATUS_TONE[lead.status]}>{LEAD_STATUS_LABELS[lead.status]}</Badge>
            <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-semibold', GRADE_TONE[lead.grade])}>Grade {lead.grade}</span>
            <span className="inline-flex items-center gap-1 text-xs text-muted"><Icon className="size-3" aria-hidden />{LEAD_SOURCE_LABELS[lead.source]}</span>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted hover:bg-paper" aria-label="Close lead"><X className="size-4" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 text-[13px]">
        <div className="flex flex-wrap gap-2">
          {lead.email && <a href={`mailto:${lead.email}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 hover:bg-paper"><Mail className="size-3.5" aria-hidden />Email</a>}
          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-2.5 hover:bg-paper"><MessageCircle className="size-3.5" aria-hidden />WhatsApp</a>}
          {lead.phone && <a href={`tel:${lead.phone}`} className="inline-flex h-8 items-center rounded-md border border-line px-2.5 hover:bg-paper">Call</a>}
        </div>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          <dt className="text-muted">Email</dt><dd className="truncate">{lead.email ?? '—'}</dd>
          <dt className="text-muted">Phone</dt><dd>{lead.phone ?? '—'}</dd>
          <dt className="text-muted">Interested in</dt><dd>{lead.productInterest ?? '—'}</dd>
          <dt className="text-muted">Campaign</dt><dd>{lead.campaign ?? '—'}</dd>
          <dt className="text-muted">Score</dt><dd className="tnum">Fit {lead.fit} · Intent {lead.intent}</dd>
          <dt className="text-muted">Arrived</dt><dd>{fmtDateTime(lead.createdAt)}</dd>
          {lead.tags.length > 0 && <><dt className="text-muted">Tags</dt><dd className="flex flex-wrap gap-1">{lead.tags.map((t) => <span key={t} className="rounded bg-paper px-1.5 py-0.5 text-[11px]">{t}</span>)}</dd></>}
        </dl>
        {lead.message && <blockquote className="rounded-md border-l-2 border-accent-600 bg-paper px-3 py-2 whitespace-pre-line">{lead.message}</blockquote>}

        {canWrite && lead.status !== 'converted' && (
          <div className="space-y-2">
            <h3 className="font-mono text-[10px] tracking-[0.08em] text-muted uppercase">Move to</h3>
            <div className="flex flex-wrap gap-1.5">
              {(['new', 'contacted', 'qualified'] as const).map((s) => (
                <button key={s} type="button" disabled={save.isPending || lead.status === s} onClick={() => save.mutate({ status: s })}
                  className={cx('h-7 rounded-full border px-3 text-xs', lead.status === s ? 'border-accent-700 bg-accent-700 text-white' : 'border-line hover:bg-paper')}>{LEAD_STATUS_LABELS[s]}</button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input aria-label="Reason lost" placeholder="Reason, if lost" value={lostReason} onChange={(e) => setLostReason(e.target.value)} />
              <Button type="button" onClick={() => save.mutate({ status: 'lost', lostReason })} disabled={!lostReason.trim()}>Mark lost</Button>
            </div>
          </div>
        )}

        {lead.buyerId ? (
          <div className="rounded-md border border-accent-600/30 bg-accent-50 p-3">
            <p className="font-medium text-accent-800">Converted to a buyer.</p>
            <div className="mt-1 flex gap-3">
              <Link className="font-medium text-accent-700 hover:underline" href={`/masters/buyer/${lead.buyerId}`}>Open buyer</Link>
              <Link className="font-medium text-accent-700 hover:underline" href="/sales/enquiries">Raise an enquiry</Link>
            </div>
          </div>
        ) : canWrite && (
          <form className="space-y-2 rounded-md border border-line p-3" onSubmit={(e) => { e.preventDefault(); convert.mutate(); }}>
            <h3 className="font-medium">Convert to buyer</h3>
            <p className="text-xs text-muted">Creates the buyer and contact from this lead. Raise the enquiry next.</p>
            <Select aria-label="Buyer country" value={countryId || suggested?.id || ''} onChange={(e) => setCountryId(e.target.value)} required>
              <option value="">Buyer country</option>
              {countries.data?.rows.map((c) => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
            </Select>
            <ErrorNote error={convert.error} />
            <Button type="submit" variant="primary" busy={convert.isPending} onClick={() => { if (!countryId && suggested) setCountryId(suggested.id); }}>Convert</Button>
          </form>
        )}

        <div className="space-y-2">
          <h3 className="font-mono text-[10px] tracking-[0.08em] text-muted uppercase">Activity</h3>
          {canWrite && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) save.mutate({ note }); }}>
              <Input aria-label="Add a note" placeholder="Add a note, e.g. called, sent price list" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button type="submit" busy={save.isPending}>Add</Button>
            </form>
          )}
          <ErrorNote error={save.error} />
          <ol className="space-y-2">
            {[...lead.notes].reverse().map((n, i) => (
              <li key={i} className="border-l-2 border-line pl-3"><p className="whitespace-pre-line">{n.text}</p><p className="text-xs text-muted">{n.by ?? 'System'} · {fmtDateTime(n.at)}</p></li>
            ))}
            <li className="border-l-2 border-line pl-3 text-xs text-muted">Arrived via {LEAD_SOURCE_LABELS[lead.source]} · {fmtDateTime(lead.createdAt)}</li>
          </ol>
        </div>
      </div>
    </aside>
  );
}

function AddLead({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [f, setF] = useState({ source: 'manual' as LeadSource, name: '', company: '', email: '', phone: '', country: '', productInterest: '', message: '' });
  const save = useMutation({ mutationFn: () => api('/v1/leads', { method: 'POST', json: f }), onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['leads'] }); onDone(); } });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Name" htmlFor="l-name" required><Input id="l-name" value={f.name} onChange={set('name')} /></Field>
      <Field label="Company" htmlFor="l-co"><Input id="l-co" value={f.company} onChange={set('company')} /></Field>
      <Field label="Email" htmlFor="l-email"><Input id="l-email" type="email" value={f.email} onChange={set('email')} /></Field>
      <Field label="Phone or WhatsApp" htmlFor="l-phone"><Input id="l-phone" value={f.phone} onChange={set('phone')} /></Field>
      <Field label="Source" htmlFor="l-src"><Select id="l-src" value={f.source} onChange={set('source')}>{LEAD_SOURCES.map((s) => <option key={s} value={s}>{LEAD_SOURCE_LABELS[s]}</option>)}</Select></Field>
      <Field label="Country code" htmlFor="l-cc" help="e.g. AE, US, DE"><Input id="l-cc" maxLength={2} value={f.country} onChange={set('country')} /></Field>
      <Field label="Interested in" htmlFor="l-pi" className="col-span-2"><Input id="l-pi" value={f.productInterest} onChange={set('productInterest')} /></Field>
      <Field label="Message" htmlFor="l-msg" className="col-span-2"><textarea id="l-msg" className="min-h-20 rounded-md border border-line px-2.5 py-1.5 text-[13px]" value={f.message} onChange={set('message')} /></Field>
      <div className="col-span-2"><ErrorNote error={save.error} /></div>
      <div className="col-span-2"><Button type="submit" variant="primary" busy={save.isPending}>Add lead</Button></div>
    </form>
  );
}

/** Paste rows from a portal export or spreadsheet: name, email, phone, company, country, source. */
function ImportLeads({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('name,email,phone,company,country,source\nRavi Shah,ravi@buildco.example,+91 98000 00000,BuildCo,IN,indiamart');
  const rows = useMemo(() => {
    const [head, ...lines] = text.trim().split('\n').map((l) => l.split(',').map((c) => c.trim()));
    if (!head) return [];
    return lines.filter((l) => l.some(Boolean)).map((l) => Object.fromEntries(head.map((h, i) => [h === 'interest' ? 'productInterest' : h, l[i] ?? ''])));
  }, [text]);
  const run = useMutation({
    mutationFn: () => api<{ added: number; results: { row: number; error?: string; duplicate?: boolean }[] }>('/v1/leads/bulk', { method: 'POST', json: { rows: rows.map((r) => ({ ...r, source: (LEAD_SOURCES as readonly string[]).includes(r.source ?? '') ? r.source : 'csv' })) } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['leads'] }),
  });
  return (
    <div className="space-y-3 text-[13px]">
      <Field label="Paste CSV rows (first line is the header)" help="Columns: name, email, phone, company, country, source, interest, message">
        <textarea className="min-h-36 rounded-md border border-line px-2.5 py-1.5 font-mono text-[12px]" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {run.data ? (
        <div className="space-y-1">
          <p><b>{run.data.added}</b> added · {run.data.results.filter((r) => r.duplicate).length} matched existing leads · {run.data.results.filter((r) => r.error).length} skipped</p>
          {run.data.results.filter((r) => r.error).map((r) => <p key={r.row} className="text-xs text-bad">Row {r.row}: {r.error}</p>)}
          <Button type="button" onClick={onDone}>Close</Button>
        </div>
      ) : (
        <><ErrorNote error={run.error} /><Button type="button" variant="primary" busy={run.isPending} disabled={!rows.length} onClick={() => run.mutate()}>Import {rows.length} {rows.length === 1 ? 'lead' : 'leads'}</Button></>
      )}
    </div>
  );
}

function CaptureForm() {
  const forms = useQuery({ queryKey: ['lead-forms'], queryFn: () => api<{ id: string; name: string; source: LeadSource }[]>('/v1/leads/forms') });
  const form = forms.data?.[0];
  if (!form) return <Spinner />;
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const url = `${origin}/api/v1/public/lead-forms/${form.id}`;
  const snippet = `<form action="${url}" method="post" onsubmit="event.preventDefault();fetch(this.action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(this)))}).then(()=>this.innerHTML='Thank you, we will reply shortly.')">
  <input name="name" placeholder="Your name" required>
  <input name="company" placeholder="Company">
  <input name="email" type="email" placeholder="Email" required>
  <input name="phone" placeholder="Phone / WhatsApp">
  <input name="productInterest" placeholder="Product you need">
  <textarea name="message" placeholder="Quantity, destination port, timeline"></textarea>
  <input name="website" style="display:none" tabindex="-1" autocomplete="off">
  <button>Send enquiry</button>
</form>`;
  return (
    <div className="space-y-3 text-[13px]">
      <p>Paste this on your website's contact page. Enquiries land in <b>Website form</b> instantly, scored and de-duplicated. Portals and ad platforms that can send a webhook can post the same fields as JSON to the address below.</p>
      <Field label="Webhook address"><Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} /></Field>
      <Field label="Website form code"><textarea readOnly className="min-h-44 rounded-md border border-line bg-paper px-2.5 py-1.5 font-mono text-[11px]" value={snippet} onFocus={(e) => e.currentTarget.select()} /></Field>
      <button type="button" className="font-medium text-accent-700 hover:underline" onClick={() => void navigator.clipboard.writeText(snippet)}>Copy form code</button>
    </div>
  );
}

export default function LeadsPage() {
  const { data: me } = useMe();
  const allowed = !!me?.permissions.includes('leads.read');
  const canWrite = !!me?.permissions.includes('leads.write');
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [q, setQ] = useState('');
  const [grade, setGrade] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'add' | 'import' | 'form' | 'rules' | null>(null);
  const params = { q, grade, ...(filter.kind === 'status' ? { status: filter.value } : filter.kind === 'source' ? { source: filter.value } : {}) };
  const list = useQuery({ queryKey: ['leads', params], queryFn: () => api<LeadList>(`/v1/leads${qs(params)}`), enabled: allowed });
  const all = useQuery({ queryKey: ['leads', 'counts'], queryFn: () => api<LeadList>('/v1/leads'), enabled: allowed });
  const open = list.data?.rows.find((r) => r.id === openId) ?? all.data?.rows.find((r) => r.id === openId);
  if (me && !allowed) return <ErrorNote error={new Error('You do not have permission to view leads.')} />;

  return (
    <div className="-m-4 flex min-h-[calc(100vh-3.5rem)] flex-col sm:-m-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Leads</h1>
          <p className="text-xs text-muted">Every enquiry from every channel, in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => setDialog('rules')}><Zap className="size-3.5" aria-hidden />Automations</Button>
          <Button type="button" onClick={() => setDialog('form')}><Globe className="size-3.5" aria-hidden />Capture form</Button>
          {canWrite && <Button type="button" onClick={() => setDialog('import')}><Upload className="size-3.5" aria-hidden />Import</Button>}
          {canWrite && <Button type="button" variant="primary" onClick={() => setDialog('add')}><Plus className="size-3.5" aria-hidden />Add lead</Button>}
        </div>
      </div>
      <div className={cx('grid min-h-0 flex-1', open ? 'lg:grid-cols-[14rem_minmax(0,1fr)_24rem]' : 'lg:grid-cols-[14rem_minmax(0,1fr)]')}>
        <div className="hidden border-r border-line bg-white p-3 lg:block"><Lists data={all.data} filter={filter} setFilter={setFilter} /></div>
        <div className="min-w-0 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="relative max-w-sm flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
              <Input aria-label="Search leads" className="pl-8" placeholder="Search name, company, email, phone or product" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <Select aria-label="Filter by grade" className="w-32" value={grade} onChange={(e) => setGrade(e.target.value)}>
              <option value="">All grades</option>{['A', 'B', 'C', 'D'].map((g) => <option key={g} value={g}>Grade {g}</option>)}
            </Select>
            <Select aria-label="List" className="w-44 lg:hidden" value={filter.kind === 'all' ? '' : `${filter.kind}:${filter.value}`}
              onChange={(e) => { const [k, v] = e.target.value.split(':'); setFilter(!k ? { kind: 'all' } : k === 'status' ? { kind: 'status', value: v as LeadStatus } : { kind: 'source', value: v as LeadSource }); }}>
              <option value="">All leads</option>
              {LEAD_STATUSES.map((s) => <option key={s} value={`status:${s}`}>{LEAD_STATUS_LABELS[s]}</option>)}
              {LEAD_SOURCES.map((s) => <option key={s} value={`source:${s}`}>{LEAD_SOURCE_LABELS[s]}</option>)}
            </Select>
          </div>
          <ErrorNote error={list.error} />
          {list.isPending ? <Spinner /> : !list.data?.rows.length ? (
            <div className="rounded-lg border border-dashed border-line bg-white px-6 py-14 text-center">
              <p className="font-medium">No leads here yet</p>
              <p className="mt-1 text-[13px] text-muted">Add one by hand, import a portal export, or put the capture form on your website.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-line bg-white">
              <table className="w-full min-w-[760px] text-left text-[13px]">
                <thead className="bg-paper text-xs text-muted">
                  <tr>{['Lead', 'Source', 'Interested in', 'Score', 'Stage', 'Arrived'].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.data.rows.map((l) => {
                    const Icon = SOURCE_ICON[l.source];
                    return (
                      <tr key={l.id} className={cx('cursor-pointer hover:bg-paper', openId === l.id && 'bg-accent-50/60')} onClick={() => setOpenId(l.id)}>
                        <td className="px-3 py-2">
                          <button type="button" className="flex items-center gap-2.5 text-left" onClick={(e) => { e.stopPropagation(); setOpenId(l.id); }}>
                            <Avatar name={l.name} />
                            <span className="min-w-0"><span className="block truncate font-medium">{l.name}</span><span className="block truncate text-xs text-muted">{[l.company, l.email ?? l.phone].filter(Boolean).join(' · ')}</span></span>
                          </button>
                        </td>
                        <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-paper px-2 py-0.5 text-xs"><Icon className="size-3 text-muted" aria-hidden />{LEAD_SOURCE_LABELS[l.source]}</span></td>
                        <td className="max-w-48 truncate px-3 py-2 text-muted">{l.productInterest ?? '—'}</td>
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-2">
                            <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-semibold', GRADE_TONE[l.grade])}>{l.grade}</span>
                            <span className="tnum text-xs text-muted">{l.fit}/{l.intent}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2"><Badge tone={STATUS_TONE[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge></td>
                        <td className="px-3 py-2 text-xs whitespace-nowrap text-muted" title={fmtDateTime(l.createdAt)}>{ago(l.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {open && <div className="fixed inset-0 z-30 bg-white lg:static lg:z-auto"><Detail key={`${open.id}-${open.version}`} lead={open} canWrite={canWrite} onClose={() => setOpenId(null)} /></div>}
      </div>
      <Dialog open={dialog !== null} onOpenChange={(o) => { if (!o) setDialog(null); }} wide={dialog === 'form' || dialog === 'rules'}
        title={dialog === 'add' ? 'Add a lead' : dialog === 'import' ? 'Import leads' : dialog === 'rules' ? 'Lead automations' : 'Capture leads from your website'}>
        {dialog === 'add' && <AddLead onDone={() => setDialog(null)} />}
        {dialog === 'import' && <ImportLeads onDone={() => setDialog(null)} />}
        {dialog === 'form' && <CaptureForm />}
        {dialog === 'rules' && <Automations canWrite={canWrite} />}
      </Dialog>
    </div>
  );
}
