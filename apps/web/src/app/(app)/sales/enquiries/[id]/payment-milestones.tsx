'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import {
  DEFAULT_MILESTONES, MILESTONE_KINDS, MILESTONE_TRIGGERS, advanceOrLcOnly, milestoneAmounts, SaveMilestonesSchema, type TradeWorkspace,
} from '@jahaaz/shared';
import { Button, ErrorNote, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtAmount } from '@/lib/format';
import { useMe } from '@/lib/providers';

type Order = NonNullable<TradeWorkspace['order']>;
type Plan = z.infer<typeof SaveMilestonesSchema>;

/** FEMA Reg 13: while any shipment is unpaid a year past its realisation date, new orders need full advance or an LC. */
function Reg13Warning({ kinds }: { kinds: { kind: string }[] }) {
  const me = useMe();
  const { data } = useQuery({
    queryKey: ['finance-caution'], queryFn: () => api<{ restricted: boolean; shipments: string[] }>('/v1/finance/caution'),
    enabled: !!me.data?.permissions.includes('finance.read'),
  });
  if (!data?.restricted || !kinds.length || advanceOrLcOnly(kinds)) return null;
  return (
    <p className="rounded-md border border-warn/40 bg-warn-50 px-3 py-2 text-[13px]" role="status">
      <strong>Advance or LC only.</strong> {data.shipments.join(', ')} {data.shipments.length === 1 ? 'is' : 'are'} unpaid more than a year past the
      realisation date. Until paid, FEMA Regulation 13 allows further exports only against full advance or an irrevocable letter of credit.
    </p>
  );
}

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
        <Reg13Warning kinds={plan} />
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
      <Reg13Warning kinds={rows.filter(Boolean)} />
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
