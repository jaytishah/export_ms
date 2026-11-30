'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  DEFAULT_MILESTONES, MILESTONE_KINDS, MILESTONE_TRIGGERS, milestoneAmounts, SaveMilestonesSchema, type TradeWorkspace,
} from '@jahaaz/shared';
import { Button, ErrorNote, Input, Select } from '@/components/ui';
import { fmtAmount } from '@/lib/format';

type Order = NonNullable<TradeWorkspace['order']>;
type Plan = z.infer<typeof SaveMilestonesSchema>;

const due = (m: { trigger: keyof typeof MILESTONE_TRIGGERS; days: number }) =>
  m.days === 0 ? `on ${MILESTONE_TRIGGERS[m.trigger].replace('after ', '')}` : `${m.days} days ${MILESTONE_TRIGGERS[m.trigger]}`;

/** Payment plan on the sales order: shares that add up to 100%, each due a number of days after an event. */
export function PaymentMilestones({ order, total, decimals, canWrite, onSave }: {
  order: Order; total: string; decimals: number; canWrite: boolean; onSave: (plan: Plan) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const plan = order.milestones;

  if (!editing) {
    return (
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold">Payment milestones</h3>
          {canWrite && <Button type="button" size="sm" onClick={() => setEditing(true)}>{plan.length ? 'Edit milestones' : 'Set milestones'}</Button>}
        </div>
        {plan.length ? (
          <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
            {plan.map((m, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                <span>{m.pct}% {MILESTONE_KINDS[m.kind]} · {due(m)}</span>
                <span className="tnum font-medium">{order.currency} {fmtAmount(m.amount, decimals)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-muted">No payment plan yet.</p>}
      </div>
    );
  }
  return <MilestoneForm order={order} total={total} decimals={decimals} onCancel={() => setEditing(false)}
    onSave={async (values) => { if (await onSave(values)) setEditing(false); }} />;
}

function MilestoneForm({ order, total, decimals, onSave, onCancel }: {
  order: Order; total: string; decimals: number; onSave: (plan: Plan) => Promise<void>; onCancel: () => void;
}) {
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<Plan>({
    resolver: zodResolver(SaveMilestonesSchema),
    defaultValues: {
      expectedVersion: order.version,
      milestones: (order.milestones.length ? order.milestones : DEFAULT_MILESTONES).map(({ kind, pct, trigger, days }) => ({ kind, pct, trigger, days })),
    },
  });
  const { fields, append, remove } = useFieldArray({ control, name: 'milestones' });
  const rows = useWatch({ control, name: 'milestones' }) ?? [];
  const shares = rows.map((row) => ({ pct: /^\d+(\.\d+)?$/.test(row?.pct ?? '') ? row.pct : '0' }));
  const amounts = milestoneAmounts(total, decimals, shares);
  const planError = errors.milestones?.root?.message ?? errors.milestones?.message;

  return (
    <form className="space-y-3 border-t border-line pt-3" noValidate onSubmit={handleSubmit(onSave)}>
      <h3 className="text-[13px] font-semibold">Payment milestones</h3>
      <ErrorNote error={planError ? new Error(planError) : null} />
      {fields.map((field, i) => {
        const id = (name: string) => `milestone-${i}-${name}`;
        const err = errors.milestones?.[i];
        return (
          <fieldset key={field.id} className="grid items-end gap-2 rounded-md border border-line p-2.5 sm:grid-cols-[1.4fr_0.7fr_1.2fr_0.7fr_auto]">
            <legend className="sr-only">Milestone {i + 1}</legend>
            <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={id('kind')}>Milestone {i + 1} type
              <Select id={id('kind')} {...register(`milestones.${i}.kind`)}>
                {Object.entries(MILESTONE_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={id('pct')}>Share (%)
              <Input id={id('pct')} inputMode="decimal" aria-invalid={!!err?.pct} {...register(`milestones.${i}.pct`)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={id('trigger')}>Due after
              <Select id={id('trigger')} {...register(`milestones.${i}.trigger`)}>
                {Object.entries(MILESTONE_TRIGGERS).map(([value, label]) => <option key={value} value={value}>{label.replace('after ', '')}</option>)}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted" htmlFor={id('days')}>Days
              <Input id={id('days')} type="number" min={0} max={365} aria-invalid={!!err?.days} {...register(`milestones.${i}.days`, { valueAsNumber: true })} />
            </label>
            <div className="flex items-center gap-2 pb-1.5">
              <span className="tnum text-[13px] text-muted">{order.currency} {fmtAmount(amounts[i] ?? '0', decimals)}</span>
              {fields.length > 1 && (
                <button type="button" className="text-xs font-medium text-bad hover:underline" onClick={() => remove(i)} aria-label={`Remove milestone ${i + 1}`}>Remove</button>
              )}
            </div>
            {err?.pct?.message && <p className="text-xs text-bad sm:col-span-5">{err.pct.message}</p>}
          </fieldset>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {fields.length < 6 && <Button type="button" onClick={() => append({ kind: 'tt', pct: '0', trigger: 'dispatch', days: 0 })}>Add milestone</Button>}
        <Button type="submit" variant="primary" busy={isSubmitting}>Save milestones</Button>
        <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
