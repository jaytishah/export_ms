'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { useState } from 'react';
import { LEAD_SOURCES, LEAD_SOURCE_LABELS, type LeadRuleView, type LeadSource, type Person } from '@jahaaz/shared';
import { Badge, Button, ErrorNote, Field, Input, Select, Spinner, cx } from '@/components/ui';
import { api } from '@/lib/api';

const GRADES = ['A', 'B', 'C', 'D'] as const;

/** One rule in plain words: "When … then …". */
function describe(r: LeadRuleView, people: Person[]) {
  const c = r.conditions, a = r.actions;
  const when = [
    c.sources.length ? `from ${c.sources.map((s) => LEAD_SOURCE_LABELS[s]).join(' or ')}` : 'from any source',
    c.grades.length ? `graded ${c.grades.join('/')}` : '', c.countries.length ? `in ${c.countries.join(', ')}` : '', c.keyword ? `mentioning "${c.keyword}"` : '',
  ].filter(Boolean).join(', ');
  const name = (id: string) => people.find((p) => p.userId === id)?.name ?? 'someone';
  const then = [
    a.assignTo.length ? (a.assignTo.length > 1 ? `share between ${a.assignTo.map(name).join(', ')}` : `assign to ${name(a.assignTo[0]!)}`) : '',
    a.addTags.length ? `tag ${a.addTags.join(', ')}` : '', a.setStatus ? `move to ${a.setStatus}` : '',
    a.taskTitle ? `task "${a.taskTitle}" due in ${a.taskDueDays}d` : '',
  ].filter(Boolean).join(', then ');
  return { when, then };
}

function toggle<T>(list: T[], v: T) { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]; }

function NewRule({ people, onDone }: { people: Person[]; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [sources, setSources] = useState<LeadSource[]>([]);
  const [grades, setGrades] = useState<string[]>([]);
  const [countries, setCountries] = useState('');
  const [keyword, setKeyword] = useState('');
  const [assignTo, setAssignTo] = useState<string[]>([]);
  const [tags, setTags] = useState('');
  const [setStatus, setSetStatus] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDueDays, setTaskDueDays] = useState('1');
  const save = useMutation({
    mutationFn: () => api('/v1/leads/rules', { method: 'POST', json: {
      name, conditions: { sources, grades, countries: countries.split(/[\s,]+/).filter(Boolean), keyword },
      actions: { assignTo, addTags: tags.split(',').map((t) => t.trim()).filter(Boolean), setStatus: setStatus || undefined, taskTitle, taskDueDays: Number(taskDueDays) || 0 },
    } }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['lead-rules'] }); onDone(); },
  });
  const chip = (on: boolean) => cx('h-7 rounded-full border px-2.5 text-xs', on ? 'border-accent-700 bg-accent-700 text-white' : 'border-line hover:bg-paper');
  return (
    <form className="space-y-4 rounded-lg border border-line p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Rule name" htmlFor="r-name" required><Input id="r-name" placeholder="e.g. Hot portal leads to Ravi" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <fieldset className="space-y-2">
        <legend className="font-mono text-[10px] tracking-[0.08em] text-muted uppercase">When a new lead arrives</legend>
        <div className="flex flex-wrap gap-1.5" aria-label="Sources">
          {LEAD_SOURCES.map((s) => <button key={s} type="button" aria-pressed={sources.includes(s)} className={chip(sources.includes(s))} onClick={() => setSources(toggle(sources, s))}>{LEAD_SOURCE_LABELS[s]}</button>)}
        </div>
        <p className="text-xs text-muted">No source chosen means every source.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <span className="text-xs font-medium text-muted">Grade</span>
            <div className="mt-1 flex gap-1.5">{GRADES.map((g) => <button key={g} type="button" aria-pressed={grades.includes(g)} className={chip(grades.includes(g))} onClick={() => setGrades(toggle(grades, g))}>{g}</button>)}</div>
          </div>
          <Field label="Countries" htmlFor="r-cc" help="Codes, e.g. AE SA QA"><Input id="r-cc" value={countries} onChange={(e) => setCountries(e.target.value)} /></Field>
          <Field label="Message mentions" htmlFor="r-kw" help="e.g. price, sample"><Input id="r-kw" value={keyword} onChange={(e) => setKeyword(e.target.value)} /></Field>
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="font-mono text-[10px] tracking-[0.08em] text-muted uppercase">Then</legend>
        <div>
          <span className="text-xs font-medium text-muted">Assign to (pick several to share leads in turn)</span>
          <div className="mt-1 flex flex-wrap gap-1.5">{people.map((p) => <button key={p.userId} type="button" aria-pressed={assignTo.includes(p.userId)} className={chip(assignTo.includes(p.userId))} onClick={() => setAssignTo(toggle(assignTo, p.userId))}>{p.name}</button>)}</div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Add tags" htmlFor="r-tags" help="Comma separated"><Input id="r-tags" value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
          <Field label="Move to" htmlFor="r-st"><Select id="r-st" value={setStatus} onChange={(e) => setSetStatus(e.target.value)}><option value="">Leave as New</option><option value="contacted">Contacted</option><option value="qualified">Qualified</option></Select></Field>
          <Field label="Create a task" htmlFor="r-task" help="e.g. Call back"><Input id="r-task" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} /></Field>
          <Field label="Task due in (days)" htmlFor="r-due"><Input id="r-due" inputMode="numeric" value={taskDueDays} onChange={(e) => setTaskDueDays(e.target.value)} /></Field>
        </div>
      </fieldset>
      <ErrorNote error={save.error} />
      <div className="flex gap-2"><Button type="submit" variant="primary" busy={save.isPending}>Save rule</Button><Button type="button" onClick={onDone}>Cancel</Button></div>
    </form>
  );
}

export function Automations({ canWrite }: { canWrite: boolean }) {
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: ['lead-rules'], queryFn: () => api<LeadRuleView[]>('/v1/leads/rules') });
  const people = useQuery({ queryKey: ['people'], queryFn: () => api<Person[]>('/v1/people') });
  const [adding, setAdding] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['lead-rules'] });
  const flip = useMutation({ mutationFn: (r: LeadRuleView) => api(`/v1/leads/rules/${r.id}`, { method: 'PATCH', json: { version: r.version, active: !r.active } }), onSuccess: refresh });
  const del = useMutation({ mutationFn: (id: string) => api(`/v1/leads/rules/${id}/delete`, { method: 'POST' }), onSuccess: refresh });
  if (rules.isPending) return <Spinner />;
  return (
    <div className="space-y-3 text-[13px]">
      <p className="text-muted">Rules run in order on every new lead, from any channel. Each action is written to the lead&apos;s activity.</p>
      <ErrorNote error={rules.error ?? flip.error ?? del.error} />
      {!rules.data?.length && !adding && <p className="rounded-md border border-dashed border-line p-4 text-center text-muted">No rules yet. Start with one that assigns portal leads asking for a price.</p>}
      <ol className="space-y-2">
        {rules.data?.map((r, i) => {
          const d = describe(r, people.data ?? []);
          return (
            <li key={r.id} className={cx('flex items-start gap-3 rounded-lg border border-line p-3', !r.active && 'opacity-60')}>
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-700"><Zap className="size-3.5" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i + 1}. {r.name} {!r.active && <Badge>Off</Badge>}</p>
                <p className="text-xs"><span className="text-muted">When a lead comes </span>{d.when}<span className="text-muted">: </span>{d.then}.</p>
                <p className="mt-0.5 text-xs text-muted">Ran {r.runs} {r.runs === 1 ? 'time' : 'times'}{r.lastRunAt ? `, last ${new Date(r.lastRunAt).toLocaleString('en-IN')}` : ''}</p>
              </div>
              {canWrite && (
                <div className="flex shrink-0 gap-2">
                  <button type="button" className="text-xs font-medium text-accent-700 hover:underline" onClick={() => flip.mutate(r)}>{r.active ? 'Turn off' : 'Turn on'}</button>
                  <button type="button" className="text-xs text-muted hover:underline" onClick={() => del.mutate(r.id)}>Delete</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {canWrite && (adding ? <NewRule people={people.data ?? []} onDone={() => setAdding(false)} /> : <Button type="button" variant="primary" onClick={() => setAdding(true)}>New rule</Button>)}
    </div>
  );
}
