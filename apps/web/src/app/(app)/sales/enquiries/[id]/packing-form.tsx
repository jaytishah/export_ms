'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { SavePackingSchema, type TradeWorkspace } from '@jahaaz/shared';
import { Button, Field, Input } from '@/components/ui';

export type PackingDraft = z.infer<typeof SavePackingSchema>;

const measurements = [
  ['packageType', 'Package type', 'text'],
  ['packages', 'Packages', 'numeric'],
  ['netKg', 'Net weight (kg)', 'decimal'],
  ['grossKg', 'Gross weight (kg)', 'decimal'],
  ['cbm', 'Volume (m³)', 'decimal'],
] as const;

export function PackingForm({ lines, shipment, busy, onSave, onCancel }: {
  lines: TradeWorkspace['enquiry']['lines'];
  shipment: NonNullable<TradeWorkspace['shipment']>;
  busy: boolean;
  onSave: (packing: PackingDraft) => Promise<void>;
  onCancel?: () => void;
}) {
  const available = shipment.packing ?? shipment.defaults;
  const { register, handleSubmit, formState: { errors } } = useForm<PackingDraft>({
    resolver: zodResolver(SavePackingSchema),
    defaultValues: {
      expectedVersion: shipment.version,
      reason: '',
      lines: lines.map(({ lineId }) => available.find((item) => item.lineId === lineId)
        ?? { lineId, packageType: '', netKg: '', grossKg: '', cbm: '' }),
    },
  });
  return (
    <form className="space-y-4" noValidate onSubmit={handleSubmit(onSave)}>
      <div className="space-y-3">
        {lines.map((line, index) => (
          <fieldset key={line.lineId} className="rounded-md border border-line px-3 pb-3 pt-2">
            <legend className="px-1 text-[13px] font-medium">{line.sku} · {line.quantity} {line.unit}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {measurements.map(([name, label, mode]) => {
                const error = errors.lines?.[index]?.[name]?.message;
                const id = `packing-${index}-${name}`;
                return (
                  <Field key={name} label={label} htmlFor={id} error={error} required>
                    <Input id={id} inputMode={mode} maxLength={name === 'packageType' ? 40 : undefined}
                      aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined}
                      {...register(`lines.${index}.${name}`, { valueAsNumber: name === 'packages' })} />
                  </Field>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <Field label="Change reason" htmlFor="packing-reason" error={errors.reason?.message}
        help="Required when measurements differ from the suggested or saved values.">
        <Input id="packing-reason" maxLength={240} aria-invalid={!!errors.reason} aria-describedby={errors.reason ? 'packing-reason-err' : undefined} {...register('reason')} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={busy}>Save packing</Button>
        {onCancel && <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
