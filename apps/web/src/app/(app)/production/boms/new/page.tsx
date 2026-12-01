'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { SaveBomSchema, type BomView } from '@jahaaz/shared';
import { RefPicker } from '@/components/record-form';
import { Button, Card, ErrorNote, Field, Input, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';

type Line = { componentId: string; quantity: string; scrapPct: string; substituteId: string };
const blank: Line = { componentId: '', quantity: '', scrapPct: '0', substituteId: '' };

export default function NewBomPage() {
  return <Suspense><NewBom /></Suspense>;
}

/** New BOM version. `?from=<bomId>` starts from an existing version, so a change is a copy, never an edit. */
function NewBom() {
  const router = useRouter();
  const from = useSearchParams().get('from');
  const source = useQuery({ queryKey: ['bom', from], queryFn: () => api<BomView>(`/v1/production/boms/${from}`), enabled: !!from });
  const [head, setHead] = useState({ productId: '', outputQty: '1', scrapPct: '0', note: '' });
  const [lines, setLines] = useState<Line[]>([{ ...blank }]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const b = source.data;
    if (!b) return;
    setHead({ productId: b.productId, outputQty: b.outputQty, scrapPct: b.scrapPct, note: b.note ?? '' });
    setLines(b.lines.map((l) => ({ componentId: l.componentId, quantity: l.quantity, scrapPct: l.scrapPct, substituteId: l.substituteId ?? '' })));
    setLabels({ [b.productId]: `${b.sku} · ${b.description}`, ...Object.fromEntries(b.lines.flatMap((l) => [[l.componentId, `${l.sku} · ${l.description}`], ...(l.substituteId ? [[l.substituteId, l.substituteSku ?? '']] : [])])) });
  }, [source.data]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = SaveBomSchema.safeParse({ ...head, lines: lines.filter((l) => l.componentId || l.quantity) });
    if (!parsed.success) { setError(new Error(parsed.error.issues[0]!.message)); return; }
    setBusy(true); setError(null);
    try {
      const { id } = await api<{ id: string }>('/v1/production/boms', { method: 'POST', json: parsed.data });
      router.push(`/production/boms/${id}`);
    } catch (err) { setError(err); setBusy(false); }
  };

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader eyebrow={<Link href="/production/boms" className="hover:underline">Bills of materials</Link>} title={from ? 'New BOM version' : 'New bill of materials'}>
        <p className="mt-0.5 text-[13px] text-muted">Saved as a draft. Activate it to use it for new work orders.</p>
      </PageHeader>
      <Card>
        <form className="space-y-4" noValidate onSubmit={save}>
          <ErrorNote error={error} />
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
            <Field label="Product this makes" htmlFor="bom-product" required>
              <RefPicker id="bom-product" refKind="product" value={head.productId || null} label={labels[head.productId] ?? null}
                onChange={(id, title) => { setHead((h) => ({ ...h, productId: id ?? '' })); if (id && title) setLabels((l) => ({ ...l, [id]: title })); }} />
            </Field>
            <Field label="Output quantity" htmlFor="bom-out" required help="Batch size the quantities below make"><Input id="bom-out" inputMode="decimal" value={head.outputQty} onChange={(e) => setHead({ ...head, outputQty: e.target.value })} /></Field>
            <Field label="Process scrap %" htmlFor="bom-scrap"><Input id="bom-scrap" inputMode="decimal" value={head.scrapPct} onChange={(e) => setHead({ ...head, scrapPct: e.target.value })} /></Field>
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-[13px] font-semibold">Components</legend>
            {lines.map((l, i) => (
              <div key={i} className="grid items-end gap-2 rounded-md border border-line p-2.5 md:grid-cols-[2fr_0.8fr_0.7fr_1.6fr_auto]">
                <Field label="Component" htmlFor={`bom-c-${i}`}>
                  <RefPicker id={`bom-c-${i}`} refKind="product" value={l.componentId || null} label={labels[l.componentId] ?? null}
                    onChange={(id, title) => { setLine(i, { componentId: id ?? '' }); if (id && title) setLabels((x) => ({ ...x, [id]: title })); }} />
                </Field>
                <Field label="Quantity" htmlFor={`bom-q-${i}`}><Input id={`bom-q-${i}`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></Field>
                <Field label="Scrap %" htmlFor={`bom-s-${i}`}><Input id={`bom-s-${i}`} inputMode="decimal" value={l.scrapPct} onChange={(e) => setLine(i, { scrapPct: e.target.value })} /></Field>
                <Field label="Substitute (optional)" htmlFor={`bom-sub-${i}`}>
                  <RefPicker id={`bom-sub-${i}`} refKind="product" value={l.substituteId || null} label={labels[l.substituteId] ?? null}
                    onChange={(id, title) => { setLine(i, { substituteId: id ?? '' }); if (id && title) setLabels((x) => ({ ...x, [id]: title })); }} />
                </Field>
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove component ${i + 1}`} disabled={lines.length === 1}
                  onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</Button>
              </div>
            ))}
            <Button type="button" size="sm" onClick={() => setLines((ls) => [...ls, { ...blank }])}>Add component</Button>
          </fieldset>
          <Field label="Note" htmlFor="bom-note"><Input id="bom-note" maxLength={500} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
          <Button type="submit" variant="primary" busy={busy}>Save draft</Button>
        </form>
      </Card>
    </div>
  );
}
