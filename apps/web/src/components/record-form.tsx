'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type Control, type FieldErrors } from 'react-hook-form';
import { defaults, masterSpec, recordSchema, type BuyerDuplicates, type CustomFieldDef, type Field as FieldSpec, type MasterSpec } from '@jahaaz/shared';
import { ApiError, api, qs, type ListResponse, type Row } from '@/lib/api';
import { Button, ErrorNote, Field, Input, Select, Textarea, cx, inputCls } from './ui';
import { midSentence } from '@/lib/format';

/** Searchable picker for a ref field. Stores the id, shows the title. */
export function RefPicker({ id, refKind, value, label, onChange, invalid }: {
  id: string; refKind: string; value: string | null; label?: string | null; onChange: (id: string | null, title?: string, row?: Row) => void; invalid?: boolean;
}) {
  const spec = masterSpec(refKind)!;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(label ?? '');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setShown(label ?? ''), [label]);
  const { data } = useQuery({
    queryKey: ['ref', refKind, q],
    queryFn: () => api<ListResponse<Row>>(`/v1/masters/${refKind}${qs({ q, pageSize: 20 })}`),
    enabled: open,
  });
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <div ref={box} className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-invalid={invalid}
        aria-autocomplete="list"
        className={cx(inputCls, 'w-full')}
        value={open ? q : shown}
        placeholder={`Search ${midSentence(spec.plural)}`}
        onFocus={() => { setOpen(true); setQ(''); }}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}
      />
      {open && (
        <ul role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-md border border-line bg-white py-1 shadow-lg">
          {value && <li><button type="button" className="w-full px-2.5 py-1.5 text-left text-xs text-muted hover:bg-paper" onClick={() => { onChange(null); setShown(''); setOpen(false); }}>Clear</button></li>}
          {data?.rows.map((r) => {
            const title = String(r[spec.title] ?? '');
            return (
              <li key={r.id} role="option" aria-selected={r.id === value}>
                <button type="button" className={cx('flex w-full items-baseline gap-2 px-2.5 py-1.5 text-left text-[13px] hover:bg-accent-50', r.id === value && 'bg-accent-50')}
                  onClick={() => { onChange(r.id, title, r); setShown(title); setOpen(false); }}>
                  <span className="truncate">{title}</span>
                  {spec.subtitle && <span className="truncate font-mono text-[11px] text-muted">{String(r[spec.subtitle] ?? '')}</span>}
                </button>
              </li>
            );
          })}
          {data && !data.rows.length && <li className="px-2.5 py-2 text-xs text-muted">No {midSentence(spec.plural)} match.</li>}
        </ul>
      )}
    </div>
  );
}

function errorOf(errors: FieldErrors, key: string): string | undefined {
  const parts = key.split('.');
  let e: unknown = errors;
  for (const p of parts) e = (e as Record<string, unknown> | undefined)?.[p];
  return (e as { message?: string } | undefined)?.message;
}

/** Form for any master, generated from its spec plus tenant custom fields. Server errors map back to fields. */
/** Live duplicate warning while entering a buyer (1.1.6): similar name in the same country, or the same website. */
function DuplicateBuyers({ control, excludeId }: { control: Control<Record<string, unknown>>; excludeId?: string }) {
  const [name, countryId, website] = useWatch({ control, name: ['legal_name', 'country_id', 'website'] }).map((v) => String(v ?? '').trim());
  const [query, setQuery] = useState({ name: '', countryId: '', website: '' });
  useEffect(() => {
    const timer = setTimeout(() => setQuery({ name: name ?? '', countryId: countryId ?? '', website: website ?? '' }), 400);
    return () => clearTimeout(timer);
  }, [name, countryId, website]);
  const result = useQuery({
    queryKey: ['buyer-duplicates', query, excludeId],
    queryFn: () => api<BuyerDuplicates>(`/v1/sales/buyers/duplicates${qs({ ...query, excludeId: excludeId ?? '' })}`),
    enabled: query.name.length >= 3,
  });
  const data = result.data;
  if (!data || (!data.matches.length && !data.hidden)) return null;
  return (
    <div className="rounded-md border border-warn/40 bg-warn-50 px-3 py-2 text-[13px]" role="status">
      <p className="font-medium">Possible duplicate buyer</p>
      <ul className="mt-1 space-y-0.5">
        {data.matches.map((m) => (
          <li key={m.id}><a className="text-accent-700 hover:underline" href={`/masters/buyer/${m.id}`} target="_blank" rel="noreferrer">{m.legalName}</a>
            <span className="text-muted"> · {m.country} · {m.reason}</span></li>
        ))}
        {data.hidden > 0 && <li className="text-muted">{data.hidden} similar buyer{data.hidden > 1 ? 's' : ''} owned by colleagues. Ask your manager before adding.</li>}
      </ul>
    </div>
  );
}

export function RecordForm({ spec, record, preset, customDefs, onSaved, onCancel }: {
  spec: MasterSpec; record?: Row; preset?: Record<string, string>; customDefs: CustomFieldDef[]; onSaved: (id: string) => void; onCancel?: () => void;
}) {
  const mode = record ? 'update' : 'create';
  const initial = record
    ? { ...Object.fromEntries(spec.fields.map((f) => [f.key, f.type === 'json' ? JSON.stringify(record[f.key] ?? {}, null, 2) : record[f.key] ?? (f.type === 'tags' ? [] : '')])), custom: record.custom ?? {} }
    : { ...defaults(spec), ...preset, custom: {} };
  const schema = recordSchema(spec, 'create', customDefs);
  const form = useForm<Record<string, unknown>>({ defaultValues: initial, resolver: zodResolver(schema as never) });
  const { register, handleSubmit, control, setError, formState } = form;
  // Read during render: react-hook-form only tracks dirty fields that are subscribed this way.
  const { dirtyFields } = formState;
  const [serverError, setServerError] = useState<unknown>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      let res: { id: string; warnings: string[] };
      if (mode === 'create') {
        res = await api(`/v1/masters/${spec.kind}`, { method: 'POST', json: values });
      } else {
        // Send only what changed, with the version we loaded (optimistic concurrency).
        const dirty = dirtyFields as Record<string, unknown>;
        const patch: Record<string, unknown> = { version: record!.version };
        for (const k of Object.keys(dirty)) patch[k] = values[k];
        res = await api(`/v1/masters/${spec.kind}/${record!.id}`, { method: 'PATCH', json: patch });
      }
      setWarnings(res.warnings);
      onSaved(res.id);
    } catch (e) {
      if (e instanceof ApiError && e.fields) for (const [k, m] of Object.entries(e.fields)) setError(k as never, { message: m });
      setServerError(e);
    }
  });

  const renderField = (f: FieldSpec, name: string, disabled = false) => {
    const id = `f-${name}`;
    const err = errorOf(formState.errors, name);
    const common = { id, 'aria-invalid': !!err, 'aria-describedby': err ? `${id}-err` : undefined, disabled };
    let input: React.ReactNode;
    switch (f.type) {
      case 'textarea': input = <Textarea {...common} {...register(name)} />; break;
      case 'json': input = (
        <Controller control={control} name={name} render={({ field }) => (
          <Textarea {...common} className="font-mono text-xs" value={typeof field.value === 'string' ? field.value : JSON.stringify(field.value ?? {}, null, 2)}
            onChange={(e) => { try { field.onChange(JSON.parse(e.target.value)); } catch { field.onChange(e.target.value); } }} />
        )} />
      ); break;
      case 'bool': input = (
        <label className="flex h-8 items-center gap-2 text-[13px]"><input type="checkbox" className="size-4 accent-accent-600" {...common} {...register(name)} /> Yes</label>
      ); break;
      case 'select': input = (
        <Select {...common} {...register(name)}>
          <option value="">Choose…</option>
          {f.options!.map((o) => <option key={o} value={o}>{o.replace(/_/g, ' ')}</option>)}
        </Select>
      ); break;
      case 'tags': input = (
        <Controller control={control} name={name} render={({ field }) => (
          <Input {...common} placeholder="Separate with commas" defaultValue={((field.value as string[]) ?? []).join(', ')}
            onChange={(e) => field.onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />
        )} />
      ); break;
      case 'ref': input = (
        <Controller control={control} name={name} render={({ field }) => (
          <RefPicker id={id} refKind={f.ref!} value={(field.value as string) || null} label={record?._refs?.[f.key] ?? null}
            invalid={!!err} onChange={(v) => field.onChange(v ?? '')} />
        )} />
      ); break;
      case 'int': input = <Input {...common} type="number" step={1} inputMode="numeric" {...register(name)} />; break;
      case 'decimal': input = <Input {...common} inputMode="decimal" className="tnum font-mono" {...register(name)} />; break;
      case 'date': input = <Input {...common} type="date" {...register(name)} />; break;
      case 'email': input = <Input {...common} type="email" {...register(name)} />; break;
      case 'url': input = <Input {...common} type="url" placeholder="https://" {...register(name)} />; break;
      default: input = <Input {...common} className={cx(f.upper && 'font-mono uppercase')} {...register(name)} />;
    }
    return (
      <Field key={name} label={f.label} htmlFor={id} error={err} help={f.masked && disabled ? 'Masked for your role' : f.help} required={f.required}
        className={f.type === 'textarea' || f.type === 'json' ? 'md:col-span-2' : undefined}>
        {input}
      </Field>
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {Object.keys(formState.errors).length > 0 && (
        <p className="rounded-md border border-bad/30 bg-bad-50 px-3 py-2 text-[13px] text-bad" role="alert">
          Please fix {Object.keys(formState.errors).length} highlighted field{Object.keys(formState.errors).length > 1 ? 's' : ''}.
        </p>
      )}
      {spec.kind === 'buyer' && <DuplicateBuyers control={control} excludeId={record?.id as string | undefined} />}
      <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2">
        {spec.fields.map((f) => renderField(f, f.key, f.masked && typeof record?.[f.key] === 'string' && String(record[f.key]).startsWith('••••')))}
      </div>
      {customDefs.length > 0 && (
        <fieldset className="border-t border-line pt-4">
          <legend className="pr-2 text-xs font-medium tracking-wide text-muted uppercase">Custom fields</legend>
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-2">
            {customDefs.map((d) => renderField({ ...d, options: d.options ?? undefined }, `custom.${d.key}`))}
          </div>
        </fieldset>
      )}
      <ErrorNote error={formState.errors.root ? null : serverError} />
      {warnings.map((w) => <p key={w} className="text-xs text-warn">{w}</p>)}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={formState.isSubmitting}>{mode === 'create' ? `Create ${midSentence(spec.label)}` : 'Save changes'}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
