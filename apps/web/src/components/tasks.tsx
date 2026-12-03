'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import type { Person, Task, TaskSubject } from '@jahaaz/shared';
import { Button, Card, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { daysUntil, fmtDate } from '@/lib/format';

const subjectLink = (task: Task) => ({ 'sales.opportunity': `/sales/enquiries/${task.subjectId}`, 'sales.lead': '/leads' })[task.subjectType];

function Due({ task }: { task: Task }) {
  if (!task.dueDate || task.doneAt) return null;
  const days = daysUntil(task.dueDate);
  return <span className={days < 0 ? 'text-bad' : days <= 1 ? 'text-warn' : 'text-muted'}> · {days < 0 ? 'overdue since' : 'due'} {fmtDate(task.dueDate)}</span>;
}

function useToggle(keys: unknown[][]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (task: Task) => api(`/v1/tasks/${task.id}`, { method: 'PATCH', json: { version: task.version, done: !task.doneAt } }),
    onSettled: () => Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}

function TaskRow({ task, onToggle, busy, showSubject }: { task: Task; onToggle: (t: Task) => void; busy: boolean; showSubject?: boolean }) {
  return (
    <li className="flex items-start gap-2 px-3 py-2 text-[13px]">
      <input type="checkbox" className="mt-0.5" checked={!!task.doneAt} disabled={busy} onChange={() => onToggle(task)}
        aria-label={`${task.doneAt ? 'Reopen' : 'Complete'} task ${task.title}`} />
      <div className="min-w-0">
        <p className={task.doneAt ? 'text-muted line-through' : undefined}>{task.title}</p>
        <p className="text-xs text-muted">
          {showSubject ? <Link className="text-accent-700 hover:underline" href={subjectLink(task)}>{task.subjectTitle}</Link> : task.assigneeName}
          <Due task={task} />
        </p>
      </div>
    </li>
  );
}

/** Tasks on one record, with a quick-add row. */
export function RecordTasks({ subjectType, subjectId, canWrite }: { subjectType: TaskSubject; subjectId: string; canWrite: boolean }) {
  const key = ['tasks', subjectType, subjectId];
  const queryClient = useQueryClient();
  const tasks = useQuery({ queryKey: key, queryFn: () => api<Task[]>(`/v1/tasks${qs({ subjectType, subjectId })}`) });
  const people = useQuery({ queryKey: ['people'], queryFn: () => api<Person[]>('/v1/people'), enabled: canWrite });
  const toggle = useToggle([key, ['my-tasks']]);
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const add = useMutation({
    mutationFn: () => api('/v1/tasks', { method: 'POST', json: { subjectType, subjectId, title, assigneeId, dueDate } }),
    onSuccess: () => { setTitle(''); setDueDate(''); return Promise.all([queryClient.invalidateQueries({ queryKey: key }), queryClient.invalidateQueries({ queryKey: ['my-tasks'] })]); },
  });
  return (
    <Card title="Tasks">
      <div className="space-y-3">
        <ErrorNote error={tasks.error ?? toggle.error ?? add.error} />
        {tasks.isPending ? <Spinner label="Loading tasks" /> : tasks.data?.length
          ? <ul className="divide-y divide-line rounded-md border border-line">{tasks.data.map((t) => <TaskRow key={t.id} task={t} busy={toggle.isPending} onToggle={(x) => toggle.mutate(x)} />)}</ul>
          : <p className="text-[13px] text-muted">No tasks yet.</p>}
        {canWrite && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
            <Field label="New task" htmlFor={`task-title-${subjectId}`} className="min-w-56 flex-1">
              <Input id={`task-title-${subjectId}`} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="Assignee" htmlFor={`task-assignee-${subjectId}`}>
              <Select id={`task-assignee-${subjectId}`} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                <option value="">Me</option>
                {people.data?.map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Due" htmlFor={`task-due-${subjectId}`}>
              <Input type="date" id={`task-due-${subjectId}`} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Button type="submit" busy={add.isPending}>Add task</Button>
          </form>
        )}
      </div>
    </Card>
  );
}

/** Open tasks assigned to the signed-in user across records (Home). */
export function MyTasks({ className }: { className?: string }) {
  const tasks = useQuery({ queryKey: ['my-tasks'], queryFn: () => api<Task[]>('/v1/tasks/mine') });
  const toggle = useToggle([['my-tasks']]);
  return (
    <Card title="My tasks" className={className}>
      <ErrorNote error={tasks.error ?? toggle.error} />
      {tasks.isPending ? <Spinner label="Loading tasks" /> : tasks.data?.length
        ? <ul className="divide-y divide-line">{tasks.data.map((t) => <TaskRow key={t.id} task={t} showSubject busy={toggle.isPending} onToggle={(x) => toggle.mutate(x)} />)}</ul>
        : <p className="text-[13px] text-muted">Nothing assigned to you.</p>}
    </Card>
  );
}
