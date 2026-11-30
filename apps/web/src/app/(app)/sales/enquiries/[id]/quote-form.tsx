'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { priceQuote, QuoteDraftSchema, type QuoteDraft, type TradeWorkspace } from '@jahaaz/shared';
import { Button, ErrorNote, Field, Input, Select, Spinner } from '@/components/ui';
import { api, qs, type ListResponse, type Row } from '@/lib/api';
import { fmtAmount } from '@/lib/format';

const costSchema = QuoteDraftSchema.pick({ fxRate: true, fxBufferPct: true, marginPct: true, freightInr: true, insuranceInr: true, lines: true });
const costFields = [
  ['fxRate', 'Exchange rate (INR per currency unit)'],
  ['fxBufferPct', 'FX buffer (%)'],
  ['marginPct', 'Target margin (%)'],
  ['freightInr', 'Freight (INR)'],
  ['insuranceInr', 'Insurance (INR)'],
] as const;

async function choices(kind: string, filters: Record<string, string> = {}) {
  const get = (page: number) => api<ListResponse<Row>>(`/v1/masters/${kind}${qs({ ...filters, page, pageSize: 500 })}`);
  const first = await get(1);
  const rows = [...first.rows];
  for (let page = 2; (page - 1) * first.pageSize < first.total; page++) rows.push(...(await get(page)).rows);
  return rows;
}

type Props = {
  workspace: TradeWorkspace;
  tenantId: string;
  busy: boolean;
  onSave: (draft: QuoteDraft) => Promise<void>;
  onCancel: () => void;
};

export function QuoteForm(props: Props) {
  const masters = useQuery({
    queryKey: ['quote-masters', props.tenantId],
    queryFn: () => Promise.all([choices('legal_entity'), choices('currency'), choices('term', { 'f.kind': 'incoterm' })]),
  });
  if (masters.isPending) return <Spinner label="Loading quotation choices" />;
  if (masters.error || !masters.data) return <ErrorNote error={masters.error} />;
  return <QuoteFields {...props} masters={masters.data} />;
}

function QuoteFields({ workspace, busy, onSave, onCancel, masters: [exporters, currencies, incoterms] }: Props & { masters: Row[][] }) {
  const { enquiry, quote } = workspace;
  const initial: QuoteDraft = quote ? { ...quote.pricing, taxTreatment: quote.pricing.taxTreatment ?? 'lut', amendmentReason: '', expectedRevision: quote.revision } : {
    expectedRevision: 0,
    entityId: exporters.length === 1 ? exporters[0]!.id : '',
    currencyId: enquiry.currencyId ?? '',
    incotermId: enquiry.incotermId ?? '',
    namedPlace: '', paymentTerms: enquiry.paymentTerms ?? '', validUntil: '',
    fxRate: '', fxBufferPct: '0', marginPct: '0', freightInr: '0', insuranceInr: '0', taxTreatment: 'lut',
    lines: enquiry.lines.map(({ lineId }) => ({ lineId, unitCostInr: '' })),
  };
  const form = useForm<QuoteDraft>({ resolver: zodResolver(QuoteDraftSchema), defaultValues: initial });
  const { register, control, handleSubmit, formState: { errors } } = form;
  const values = useWatch({ control });
  const currency = currencies.find((row) => row.id === values.currencyId);
  const decimals = Number(currency?.minor_units ?? 2);
  const cost = costSchema.safeParse(values);
  const estimate = currency && decimals >= 0 && decimals <= 4 && cost.success
    ? priceQuote(enquiry.lines, cost.data, decimals)
    : null;

  const amending = quote?.status === 'accepted';
  return (
    <form className="space-y-5" noValidate onSubmit={handleSubmit(onSave)}>
      {amending && (
        <Field label="Amendment reason" htmlFor="quote-amendment" error={errors.amendmentReason?.message} required
          help="The revised quotation goes through approval and buyer acceptance again. Issued documents go out of date once the buyer accepts.">
          <Input id="quote-amendment" maxLength={240} aria-invalid={!!errors.amendmentReason}
            aria-describedby={errors.amendmentReason ? 'quote-amendment-err' : undefined} {...register('amendmentReason')} />
        </Field>
      )}
      <div className="grid gap-3 lg:grid-cols-3 sm:grid-cols-2">
        {quote ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">Exporter</span>
            <p className="py-1.5 text-[13px]">{quote.snapshot.exporter.name}</p>
          </div>
        ) : (
          <Field label="Exporter" htmlFor="quote-exporter" error={errors.entityId?.message} required>
            <Select id="quote-exporter" aria-invalid={!!errors.entityId} aria-describedby={errors.entityId ? 'quote-exporter-err' : undefined} {...register('entityId')}>
              <option value="">Select exporter</option>
              {exporters.map((row) => <option key={row.id} value={row.id}>{String(row.legal_name)}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Currency" htmlFor="quote-currency" error={errors.currencyId?.message} required>
          <Select id="quote-currency" aria-invalid={!!errors.currencyId} aria-describedby={errors.currencyId ? 'quote-currency-err' : undefined} {...register('currencyId')}>
            <option value="">Select currency</option>
            {currencies.map((row) => <option key={row.id} value={row.id}>{String(row.code)}</option>)}
          </Select>
        </Field>
        <Field label="Incoterm" htmlFor="quote-incoterm" error={errors.incotermId?.message} required>
          <Select id="quote-incoterm" aria-invalid={!!errors.incotermId} aria-describedby={errors.incotermId ? 'quote-incoterm-err' : undefined} {...register('incotermId')}>
            <option value="">Select Incoterm</option>
            {incoterms.map((row) => <option key={row.id} value={row.id}>{String(row.code)}</option>)}
          </Select>
        </Field>
        <Field label="Named place" htmlFor="quote-place" error={errors.namedPlace?.message} required>
          <Input id="quote-place" maxLength={160} aria-invalid={!!errors.namedPlace} aria-describedby={errors.namedPlace ? 'quote-place-err' : undefined} {...register('namedPlace')} />
        </Field>
        <Field label="Payment terms" htmlFor="quote-payment" error={errors.paymentTerms?.message} required>
          <Input id="quote-payment" maxLength={400} aria-invalid={!!errors.paymentTerms} aria-describedby={errors.paymentTerms ? 'quote-payment-err' : undefined} {...register('paymentTerms')} />
        </Field>
        <Field label="Valid until" htmlFor="quote-expiry" error={errors.validUntil?.message} required>
          <Input type="date" id="quote-expiry" aria-invalid={!!errors.validUntil} aria-describedby={errors.validUntil ? 'quote-expiry-err' : undefined} {...register('validUntil')} />
        </Field>
        <Field label="GST treatment" htmlFor="quote-tax" required>
          <Select id="quote-tax" {...register('taxTreatment')}>
            <option value="lut">Under LUT, without IGST</option>
            <option value="igst">On payment of IGST</option>
          </Select>
        </Field>
        {values.taxTreatment === 'igst' && (
          <Field label="IGST rate (%)" htmlFor="quote-igst" error={errors.igstPct?.message} required>
            <Input id="quote-igst" inputMode="decimal" aria-invalid={!!errors.igstPct} aria-describedby={errors.igstPct ? 'quote-igst-err' : undefined} {...register('igstPct')} />
          </Field>
        )}
      </div>

      <fieldset className="space-y-3 border-t border-line pt-3">
        <legend className="pr-2 text-[13px] font-semibold">Pricing</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {costFields.map(([name, label]) => {
            const id = `quote-${name}`;
            const error = errors[name]?.message;
            return (
              <Field key={name} label={label} htmlFor={id} error={error} required>
                <Input id={id} inputMode="decimal" aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...register(name)} />
              </Field>
            );
          })}
        </div>
        <div className="divide-y divide-line rounded-md border border-line">
          {enquiry.lines.map((line, index) => {
            const id = `quote-unit-cost-${index}`;
            const error = errors.lines?.[index]?.unitCostInr?.message;
            const amount = estimate?.lines[index]?.amount;
            return (
              <div key={line.lineId} className="grid items-start gap-3 px-3 py-2.5 md:grid-cols-[minmax(0,2fr)_minmax(120px,1fr)_minmax(90px,1fr)]">
                <div>
                  <p className="text-[13px] font-medium">{line.description}</p>
                  <p className="text-xs text-muted">{line.sku} · {line.quantity} {line.unit}</p>
                </div>
                <Field label="Unit cost (INR)" htmlFor={id} error={error} required>
                  <Input id={id} inputMode="decimal" aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...register(`lines.${index}.unitCostInr`)} />
                </Field>
                {amount && <p className="tnum text-[13px] text-muted md:pt-5 md:text-right">{String(currency?.code)} {fmtAmount(amount, decimals)}</p>}
              </div>
            );
          })}
        </div>
        {estimate && (
          <div className="flex flex-wrap justify-between gap-3 rounded-md bg-paper px-3 py-2.5 text-[13px] tnum" aria-live="polite">
            <span className="text-muted">Cost INR {fmtAmount(estimate.costInr)}</span>
            <span className="font-semibold">Quote total {String(currency?.code)} {fmtAmount(estimate.total, decimals)}</span>
          </div>
        )}
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={busy}>Save quotation</Button>
        <Button type="button" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
