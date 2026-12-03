'use client';
import { useState } from 'react';
import { CONTAINERS, compareQuotes, gstSplit, loadability, type ContainerCode, importDuty, landedCost, sscc, vgm, type LandedCostBasis, type SupplierQuote } from '@jahaaz/shared';
import { Card, DocField, Field, Input, PageHeader, Select } from '@/components/ui';
import { fmtAmount } from '@/lib/format';

/** Runs a calculation and turns a validation error into a message instead of a crash. */
function attempt<T>(fn: () => T): { ok: T } | { error: string } {
  try { return { ok: fn() }; } catch (e) {
    const issues = (e as { issues?: { message: string }[] }).issues;
    return { error: issues?.[0]?.message ?? (e as Error).message };
  }
}

const num = (label: string, value: string, set: (v: string) => void, help?: string) => (
  <Field label={label} help={help}><Input inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} /></Field>
);
const Result = ({ children }: { children: React.ReactNode }) => <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-paper p-3 sm:grid-cols-3">{children}</div>;
const Problem = ({ text }: { text: string }) => <p className="mt-4 text-[13px] text-bad" role="alert">{text}</p>;

function DutyCard() {
  const [av, setAv] = useState('100000');
  const [bcd, setBcd] = useState('10');
  const [sws, setSws] = useState('10');
  const [igst, setIgst] = useState('18');
  const r = attempt(() => importDuty({ assessableValue: av, bcdPct: bcd, swsPctOfBcd: sws, igstPct: igst }));
  return (
    <Card title="Import duty">
      <div className="grid grid-cols-2 gap-3">
        {num('Assessable value (INR, CIF)', av, setAv)}{num('Basic customs duty %', bcd, setBcd)}
        {num('Social welfare surcharge % of BCD', sws, setSws)}{num('IGST %', igst, setIgst)}
      </div>
      {'error' in r ? <Problem text={r.error} /> : (
        <Result>
          <DocField label="BCD" value={fmtAmount(r.ok.bcd)} /><DocField label="SWS" value={fmtAmount(r.ok.sws)} />
          <DocField label="IGST" value={fmtAmount(r.ok.igst)} /><DocField label="Total duty" value={<b>{fmtAmount(r.ok.totalDuty)}</b>} />
          <DocField label="Input credit (IGST)" value={fmtAmount(r.ok.inputCredit)} /><DocField label="Cost into stock" value={fmtAmount(r.ok.cost)} />
        </Result>
      )}
      <p className="mt-2 text-xs text-muted">Rates are inputs. Take them from the regulatory rules for the HS code and verify before filing.</p>
    </Card>
  );
}

interface Line { label: string; quantity: string; value: string; weightKg: string }

function LandedCard() {
  const [basis, setBasis] = useState<LandedCostBasis>('value');
  const [charges, setCharges] = useState('Freight 12000\nInsurance 800\nCustoms duty 30980\nClearing 4500');
  const [lines, setLines] = useState<Line[]>([
    { label: 'Glaze A', quantity: '1000', value: '60000', weightKg: '1100' },
    { label: 'Frit B', quantity: '500', value: '40000', weightKg: '520' },
  ]);
  const parsed = charges.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(.*?)\s+(-?[\d.]+)$/.exec(l);
    return { label: m?.[1] ?? l, amount: m?.[2] ?? '' };
  });
  const r = attempt(() => landedCost({ basis, charges: parsed, lines }));
  const edit = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <Card title="Landed cost" className="lg:col-span-2">
      <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <Field label="Allocate charges by">
            <Select value={basis} onChange={(e) => setBasis(e.target.value as LandedCostBasis)}>
              <option value="value">Value</option><option value="quantity">Quantity</option><option value="weight">Weight</option>
            </Select>
          </Field>
          <Field label="Charges, one per line" help="Name then amount in INR">
            <textarea className="min-h-28 rounded-md border border-line px-2.5 py-1.5 text-[13px]" value={charges} onChange={(e) => setCharges(e.target.value)} />
          </Field>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-[13px]">
            <thead className="text-xs text-muted"><tr><th className="py-1">Item</th><th>Quantity</th><th>Value (INR)</th><th>Weight (kg)</th><th className="text-right">Charges</th><th className="text-right">Unit cost</th></tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const out = 'ok' in r ? r.ok.lines[i] : undefined;
                return (
                  <tr key={i}>
                    {(['label', 'quantity', 'value', 'weightKg'] as const).map((k) => (
                      <td key={k} className="py-1 pr-2"><Input aria-label={`${k} line ${i + 1}`} value={l[k]} onChange={(e) => edit(i, k, e.target.value)} /></td>
                    ))}
                    <td className="tnum text-right">{out ? fmtAmount(out.charges) : ''}</td>
                    <td className="tnum text-right font-medium">{out ? fmtAmount(out.unitCost, 4) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2 flex gap-3 text-[13px]">
            <button type="button" className="font-medium text-accent-700 hover:underline" onClick={() => setLines([...lines, { label: '', quantity: '', value: '', weightKg: '0' }])}>Add item</button>
            {lines.length > 1 && <button type="button" className="text-muted hover:underline" onClick={() => setLines(lines.slice(0, -1))}>Remove last</button>}
          </div>
          {'error' in r ? <Problem text={r.error} /> : (
            <Result>
              <DocField label="Goods value" value={fmtAmount(r.ok.value)} /><DocField label="Charges" value={fmtAmount(r.ok.charges)} />
              <DocField label="Landed cost" value={<b>{fmtAmount(r.ok.landed)}</b>} />
            </Result>
          )}
        </div>
      </div>
    </Card>
  );
}

function GstCard() {
  const [taxable, setTaxable] = useState('10000');
  const [rate, setRate] = useState('18');
  const [from, setFrom] = useState('24');
  const [to, setTo] = useState('27');
  const [sez, setSez] = useState(false);
  const r = attempt(() => gstSplit(taxable, rate, from, to, sez));
  return (
    <Card title="Domestic GST">
      <div className="grid grid-cols-2 gap-3">
        {num('Taxable value', taxable, setTaxable)}{num('GST rate %', rate, setRate)}
        {num('Supplier state code', from, setFrom, 'e.g. 24 Gujarat')}{num('Place of supply state code', to, setTo, 'e.g. 27 Maharashtra')}
      </div>
      <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={sez} onChange={(e) => setSez(e.target.checked)} /> Supply to a SEZ unit</label>
      {'error' in r ? <Problem text={r.error} /> : (
        <Result>
          <DocField label="CGST" value={fmtAmount(r.ok.cgst)} /><DocField label="SGST" value={fmtAmount(r.ok.sgst)} />
          <DocField label="IGST" value={fmtAmount(r.ok.igst)} /><DocField label="Total tax" value={<b>{fmtAmount(r.ok.tax)}</b>} />
          <DocField label="Supply" value={r.ok.kind === 'intra' ? 'Within the state' : 'Inter-state'} />
        </Result>
      )}
    </Card>
  );
}

function LabelsCard() {
  const [prefix, setPrefix] = useState('8901234');
  const [ext, setExt] = useState('0');
  const [start, setStart] = useState('1');
  const [count, setCount] = useState('5');
  const r = attempt(() => {
    const n = Math.min(Math.max(Number(count) || 0, 0), 200);
    return Array.from({ length: n }, (_, i) => sscc(Number(ext), prefix, Number(start) + i));
  });
  return (
    <Card title="SSCC carton labels">
      <div className="grid grid-cols-2 gap-3">
        {num('GS1 company prefix', prefix, setPrefix, '7 to 10 digits from GS1 India')}{num('Extension digit', ext, setExt)}
        {num('First serial', start, setStart)}{num('How many (max 200)', count, setCount)}
      </div>
      {'error' in r ? <Problem text={r.error} /> : (
        <ol className="mt-4 max-h-48 space-y-1 overflow-y-auto rounded-md bg-paper p-3 font-mono text-[13px]">
          {r.ok.map((code) => <li key={code}>(00) {code}</li>)}
        </ol>
      )}
    </Card>
  );
}

function LoadCard() {
  const [dims, setDims] = useState({ l: '60', w: '60', h: '10', kg: '30' });
  const [code, setCode] = useState<ContainerCode>('20GP');
  const [upright, setUpright] = useState(false);
  const r = attempt(() => loadability({ lengthCm: Number(dims.l), widthCm: Number(dims.w), heightCm: Number(dims.h), grossKg: Number(dims.kg) || 0 }, code, upright));
  const field = (k: keyof typeof dims, label: string) => num(label, dims[k], (v) => setDims({ ...dims, [k]: v }));
  return (
    <Card title="Container loading">
      <div className="grid grid-cols-2 gap-3">
        {field('l', 'Carton length (cm)')}{field('w', 'Carton width (cm)')}{field('h', 'Carton height (cm)')}{field('kg', 'Carton gross weight (kg)')}
        <Field label="Container">
          <Select value={code} onChange={(e) => setCode(e.target.value as ContainerCode)}>
            {(Object.keys(CONTAINERS) as ContainerCode[]).map((c) => <option key={c} value={c}>{CONTAINERS[c].label}</option>)}
          </Select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" checked={upright} onChange={(e) => setUpright(e.target.checked)} /> This way up only</label>
      </div>
      {'error' in r ? <Problem text={r.error} /> : (
        <Result>
          <DocField label="Cartons" value={<b>{r.ok.count.toLocaleString('en-IN')}</b>} />
          <DocField label="Layout" value={`${r.ok.along} × ${r.ok.across} × ${r.ok.layers} high`} />
          <DocField label="Limited by" value={r.ok.limitedBy === 'weight' ? 'Payload' : 'Space'} />
          <DocField label="Volume used" value={`${r.ok.volumeUsedPct}%`} />
          <DocField label="Payload used" value={`${r.ok.weightUsedPct}%`} />
          <DocField label="Cargo weight" value={`${fmtAmount(String(r.ok.cargoKg))} kg`} />
        </Result>
      )}
      <p className="mt-2 text-xs text-muted">One carton size, stacked in a grid. Check the actual container&apos;s door plate for its payload.</p>
    </Card>
  );
}

function VgmCard() {
  const [cargo, setCargo] = useState('18500');
  const [dunnage, setDunnage] = useState('150');
  const [tare, setTare] = useState('3750');
  const [max, setMax] = useState('30480');
  const r = attempt(() => vgm([cargo], dunnage, tare, max));
  return (
    <Card title="Verified gross mass (VGM)">
      <div className="grid grid-cols-2 gap-3">
        {num('Cargo gross weight (kg)', cargo, setCargo, 'From the packing list')}{num('Dunnage and lashing (kg)', dunnage, setDunnage)}
        {num('Container tare (kg)', tare, setTare, 'From the container door')}{num('Max gross mass (kg)', max, setMax)}
      </div>
      {'error' in r ? <Problem text={r.error} /> : (
        <Result>
          <DocField label="VGM" value={<b>{fmtAmount(r.ok.vgmKg)} kg</b>} />
          <DocField label={r.ok.overweight ? 'Over the limit by' : 'Headroom'} value={<span className={r.ok.overweight ? 'text-bad' : ''}>{fmtAmount(r.ok.headroomKg.replace('-', ''))} kg</span>} />
        </Result>
      )}
      <p className="mt-2 text-xs text-muted">SOLAS method 2. File the VGM with the shipping line before the cut-off.</p>
    </Card>
  );
}

function QuotesCard() {
  const [rows, setRows] = useState<SupplierQuote[]>([
    { supplier: 'Supplier A', unitPrice: '92', leadDays: 25, quality: 75, creditDays: 0 },
    { supplier: 'Supplier B', unitPrice: '100', leadDays: 10, quality: 90, creditDays: 30 },
    { supplier: 'Supplier C', unitPrice: '97', leadDays: 15, quality: 85, creditDays: 45 },
  ]);
  const [w, setW] = useState({ price: 50, lead: 20, quality: 20, credit: 10 });
  const ok = new Set(rows.map((r) => r.supplier.trim())).size === rows.length && rows.every((r) => r.supplier.trim() && /^\d+(\.\d+)?$/.test(r.unitPrice.trim()));
  const ranked = ok ? compareQuotes(rows.map((r) => ({ ...r, unitPrice: r.unitPrice.trim() })), w) : [];
  const rank = new Map(ranked.map((r) => [r.supplier, r]));
  const set = (i: number, patch: Partial<SupplierQuote>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const n = (v: string) => Math.max(0, Number(v) || 0);
  return (
    <Card title="Compare supplier quotes" className="lg:col-span-2">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="text-xs text-muted"><tr><th className="py-1">Supplier</th><th>Unit price</th><th>Lead days</th><th>Quality (0–100)</th><th>Credit days</th><th className="text-right">Score</th><th className="text-right">Rank</th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const out = rank.get(r.supplier);
              return (
                <tr key={i} className={out?.rank === 1 ? 'bg-accent-50' : ''}>
                  <td className="py-1 pr-2"><Input aria-label={`Supplier ${i + 1}`} value={r.supplier} onChange={(e) => set(i, { supplier: e.target.value })} /></td>
                  <td className="pr-2"><Input aria-label={`Price ${i + 1}`} inputMode="decimal" value={r.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} /></td>
                  <td className="pr-2"><Input aria-label={`Lead days ${i + 1}`} inputMode="numeric" value={r.leadDays} onChange={(e) => set(i, { leadDays: n(e.target.value) })} /></td>
                  <td className="pr-2"><Input aria-label={`Quality ${i + 1}`} inputMode="numeric" value={r.quality} onChange={(e) => set(i, { quality: Math.min(100, n(e.target.value)) })} /></td>
                  <td className="pr-2"><Input aria-label={`Credit days ${i + 1}`} inputMode="numeric" value={r.creditDays} onChange={(e) => set(i, { creditDays: n(e.target.value) })} /></td>
                  <td className="tnum text-right font-medium">{out?.score ?? ''}</td>
                  <td className="tnum text-right">{out ? `#${out.rank}` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {(['price', 'lead', 'quality', 'credit'] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-xs text-muted capitalize">{k} weight
            <Input className="w-20" inputMode="numeric" value={w[k]} onChange={(e) => setW({ ...w, [k]: n(e.target.value) })} /></label>
        ))}
        <button type="button" className="text-[13px] font-medium text-accent-700 hover:underline" onClick={() => setRows([...rows, { supplier: `Supplier ${String.fromCharCode(65 + rows.length)}`, unitPrice: '', leadDays: 0, quality: 0, creditDays: 0 }])}>Add supplier</button>
        {rows.length > 2 && <button type="button" className="text-[13px] text-muted hover:underline" onClick={() => setRows(rows.slice(0, -1))}>Remove last</button>}
      </div>
      {!ok && <Problem text="Give every supplier a unique name and a unit price." />}
      <p className="mt-2 text-xs text-muted">Each criterion scores 0–100 against the best quote, then the weights combine them.</p>
    </Card>
  );
}

export default function ToolsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Calculators"><p className="mt-0.5 text-[13px] text-muted">Import duty, landed cost, domestic GST, supplier quote comparison, container loading, carton labels and container weight. Nothing here is saved.</p></PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DutyCard /><GstCard /><LandedCard /><QuotesCard /><LoadCard /><VgmCard /><LabelsCard />
      </div>
    </div>
  );
}
