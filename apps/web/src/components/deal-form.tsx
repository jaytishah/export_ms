'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { UpdateDealSchema, type Deal, type PipelineBoard, type UpdateDeal } from '@jahaaz/shared';
import { Button, ErrorNote, Field, Input, Select, Textarea } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';

type Stage = Pick<PipelineBoard['stages'][number], 'id' | 'name' | 'outcome'>;

export const dealPath = (id: string) => `/v1/sales/enquiries/${id}/deal`;

export function dealValues(deal: Deal, stageId = deal.stageId): UpdateDeal {
  return {
    expectedVersion: deal.version, stageId,
    estimateValue: deal.estimateValue?.replace(/\.?0+$/, '') ?? '', estimateCurrencyId: deal.estimateCurrencyId ?? '',
    expectedClose: deal.expectedClose ?? '', nextStep: deal.nextStep ?? '', nextStepDue: deal.nextStepDue ?? '',
    competitors: deal.competitors ?? '', outcomeReason: deal.outcomeReason ?? '',
  };
}

/** Edits stage, value, close date, next step, competitors and won/lost reason for one enquiry. */
export function DealForm({ deal, stages, stageId, onSaved, onCancel }: {
  deal: Deal; stages: Stage[]; stageId?: string; onSaved: () => void; onCancel?: () => void;
}) {
  const currencies = useQuery({
    queryKey: ['deal-currencies'],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/currency${qs({ pageSize: 500 })}`),
  });
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<UpdateDeal>({
    resolver: zodResolver(UpdateDealSchema), defaultValues: dealValues(deal, stageId),
  });
  const [error, setError] = useState<unknown>();
  const selectedId = useWatch({ control, name: 'stageId' });
  const selected = stages.find((stage) => stage.id === selectedId);
  const save = handleSubmit(async (values) => {
    setError(null);
    try {
      await api(dealPath(deal.id), { method: 'PATCH', json: values });
      onSaved();
    } catch (e) {
      setError(e);
    }
  });
  const field = (name: keyof UpdateDeal) => ({
    id: `deal-${deal.id}-${name}`,
    'aria-invalid': !!errors[name],
    'aria-describedby': errors[name] ? `deal-${deal.id}-${name}-err` : undefined,
  });

  return (
    <form className="space-y-3" noValidate onSubmit={save}>
      <ErrorNote error={error ?? currencies.error} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Stage" htmlFor={field('stageId').id} error={errors.stageId?.message} required>
          <Select {...field('stageId')} {...register('stageId')}>
            {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
          </Select>
        </Field>
        <Field label="Estimated value" htmlFor={field('estimateValue').id} error={errors.estimateValue?.message}
          help={deal.valueSource === 'quote' ? 'The quotation total is used while a quote exists' : undefined}>
          <Input inputMode="decimal" {...field('estimateValue')} {...register('estimateValue')} />
        </Field>
        <Field label="Estimate currency" htmlFor={field('estimateCurrencyId').id} error={errors.estimateCurrencyId?.message}>
          <Select {...field('estimateCurrencyId')} {...register('estimateCurrencyId')}>
            <option value="">None</option>
            {currencies.data?.rows.map((row) => <option key={row.id} value={row.id}>{String(row.code)}</option>)}
          </Select>
        </Field>
        <Field label="Expected close" htmlFor={field('expectedClose').id} error={errors.expectedClose?.message}>
          <Input type="date" {...field('expectedClose')} {...register('expectedClose')} />
        </Field>
        <Field label="Next step" htmlFor={field('nextStep').id} error={errors.nextStep?.message}>
          <Input maxLength={240} {...field('nextStep')} {...register('nextStep')} />
        </Field>
        <Field label="Next step due" htmlFor={field('nextStepDue').id} error={errors.nextStepDue?.message}
          help={selected && selected.outcome !== 'open' ? 'Cleared when the deal is won or lost' : undefined}>
          <Input type="date" {...field('nextStepDue')} {...register('nextStepDue')} />
        </Field>
      </div>
      <Field label="Competitors" htmlFor={field('competitors').id} error={errors.competitors?.message}>
        <Input maxLength={400} {...field('competitors')} {...register('competitors')} />
      </Field>
      <Field label={selected?.outcome === 'won' ? 'Win reason' : 'Loss reason'} htmlFor={field('outcomeReason').id}
        error={errors.outcomeReason?.message} required={selected?.outcome === 'lost'}>
        <Textarea rows={2} maxLength={400} {...field('outcomeReason')} {...register('outcomeReason')} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={isSubmitting}>Save deal</Button>
        {onCancel && <Button type="button" disabled={isSubmitting} onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
