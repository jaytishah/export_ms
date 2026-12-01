import { z } from 'zod';
import { Dec, decimalStr } from './money';

const fix = (v: Dec, scale: number) => v.toDecimalPlaces(scale, Dec.ROUND_HALF_UP).toFixed(scale);

/**
 * Splits `amount` across weights so the parts sum exactly to the amount at `scale` decimals
 * (largest remainder; ties go to the earlier line). Zero total weight spreads evenly.
 */
export function allocate(amount: string, weights: string[], scale = 2): string[] {
  if (!weights.length) return [];
  const unit = new Dec(10).pow(scale);
  const units = new Dec(amount).times(unit).toDecimalPlaces(0, Dec.ROUND_HALF_UP);
  const w = weights.map((x) => new Dec(x));
  const total = w.reduce((a, b) => a.plus(b), new Dec(0));
  const shares = total.isZero() ? w.map(() => units.div(w.length)) : w.map((x) => units.times(x).div(total));
  const floors = shares.map((s) => s.floor());
  let left = units.minus(floors.reduce((a, b) => a.plus(b), new Dec(0))).toNumber();
  const order = shares.map((s, i) => ({ i, r: s.minus(floors[i]!) })).sort((a, b) => b.r.comparedTo(a.r) || a.i - b.i);
  for (const { i } of order) { if (left <= 0) break; floors[i] = floors[i]!.plus(1); left -= 1; }
  return floors.map((f) => fix(f.div(unit), scale));
}

export const LandedCostBasis = ['quantity', 'value', 'weight'] as const;
export type LandedCostBasis = (typeof LandedCostBasis)[number];

export const LandedCostSchema = z.object({
  basis: z.enum(LandedCostBasis),
  charges: z.array(z.object({ label: z.string().trim().min(1).max(80), amount: decimalStr(2) })).min(1).max(20),
  lines: z.array(z.object({
    label: z.string().trim().min(1).max(120), quantity: decimalStr(6), value: decimalStr(2), weightKg: decimalStr(3).default('0'),
  })).min(1).max(200),
});
export type LandedCostInput = z.input<typeof LandedCostSchema>;

/**
 * Landed cost (2.3.3): each charge (freight, insurance, duty, clearing) is allocated to lines by quantity,
 * value or weight; the unit landed cost is (value + allocated charges) / quantity, to 4 decimals.
 */
export function landedCost(input: LandedCostInput) {
  const { basis, charges, lines } = LandedCostSchema.parse(input);
  const weights = lines.map((l) => (basis === 'quantity' ? l.quantity : basis === 'value' ? l.value : l.weightKg));
  const perCharge = charges.map((c) => allocate(c.amount, weights));
  const out = lines.map((l, i) => {
    const extra = perCharge.reduce((a, parts) => a.plus(parts[i]!), new Dec(0));
    const landed = new Dec(l.value).plus(extra);
    const qty = new Dec(l.quantity);
    return { label: l.label, value: fix(new Dec(l.value), 2), charges: fix(extra, 2), landed: fix(landed, 2), unitCost: qty.isZero() ? '0.0000' : fix(landed.div(qty), 4) };
  });
  const sum = (k: 'value' | 'charges' | 'landed') => fix(out.reduce((a, r) => a.plus(r[k]), new Dec(0)), 2);
  return { lines: out, value: sum('value'), charges: sum('charges'), landed: sum('landed') };
}

export const ImportDutySchema = z.object({
  /** CIF value in INR (invoice converted at the customs rate, plus freight and insurance). */
  assessableValue: decimalStr(2),
  bcdPct: decimalStr(4), swsPctOfBcd: decimalStr(4).default('10'), igstPct: decimalStr(4), compCessPct: decimalStr(4).default('0'),
});

/**
 * Import duty (2.3.2), all in INR: BCD on assessable value; Social Welfare Surcharge as a % of BCD;
 * IGST and compensation cess on (assessable value + BCD + SWS). IGST and cess are claimable input credit.
 * Rates are inputs: they come from effective-dated rules, never hard-coded here.
 */
export function importDuty(input: z.input<typeof ImportDutySchema>) {
  const i = ImportDutySchema.parse(input);
  const av = new Dec(i.assessableValue);
  const bcd = av.times(i.bcdPct).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  const sws = bcd.times(i.swsPctOfBcd).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  const igstBase = av.plus(bcd).plus(sws);
  const igst = igstBase.times(i.igstPct).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  const cess = igstBase.times(i.compCessPct).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  const duty = bcd.plus(sws).plus(igst).plus(cess);
  return {
    bcd: fix(bcd, 2), sws: fix(sws, 2), igstBase: fix(igstBase, 2), igst: fix(igst, 2), cess: fix(cess, 2),
    totalDuty: fix(duty, 2), inputCredit: fix(igst.plus(cess), 2), cost: fix(av.plus(bcd).plus(sws), 2),
  };
}

/**
 * Domestic GST (2.4.2): supplier and place of supply in the same state → CGST + SGST halves (the odd paisa
 * goes to CGST so the parts always sum to the full tax); different states or a SEZ → IGST.
 */
export function gstSplit(taxable: string, ratePct: string, supplierState: string, placeOfSupply: string, sez = false) {
  const tax = new Dec(taxable).times(ratePct).div(100).toDecimalPlaces(2, Dec.ROUND_HALF_UP);
  if (sez || supplierState.trim().toUpperCase() !== placeOfSupply.trim().toUpperCase()) {
    return { kind: 'inter' as const, cgst: '0.00', sgst: '0.00', igst: fix(tax, 2), tax: fix(tax, 2) };
  }
  const sgst = tax.div(2).toDecimalPlaces(2, Dec.ROUND_DOWN);
  return { kind: 'intra' as const, cgst: fix(tax.minus(sgst), 2), sgst: fix(sgst, 2), igst: '0.00', tax: fix(tax, 2) };
}

/** GS1 mod-10 check digit for the digits given (GTIN, SSCC, GLN): weights 3,1,3,… from the right. */
export function gs1CheckDigit(digits: string): number {
  if (!/^\d+$/.test(digits)) throw new Error('GS1 data must be digits');
  let sum = 0;
  for (let i = 0; i < digits.length; i++) sum += Number(digits[digits.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

/** 18-digit SSCC for a carton or pallet (3.4.3): extension digit + company prefix + serial, padded, + check digit. */
export function sscc(extension: number, companyPrefix: string, serial: number): string {
  if (!/^\d{7,10}$/.test(companyPrefix)) throw new Error('GS1 company prefix is 7 to 10 digits');
  if (!Number.isInteger(extension) || extension < 0 || extension > 9) throw new Error('Extension digit is 0 to 9');
  const serialLen = 16 - companyPrefix.length;
  const s = String(serial);
  if (!Number.isInteger(serial) || serial < 0 || s.length > serialLen) throw new Error(`Serial must fit in ${serialLen} digits`);
  const body = `${extension}${companyPrefix}${s.padStart(serialLen, '0')}`;
  return body + gs1CheckDigit(body);
}

/**
 * Verified Gross Mass (3.4.5), SOLAS method 2: cargo gross weight + packing and securing material + container tare.
 * Also reports headroom against the container's maximum gross mass.
 */
export function vgm(cargoGrossKg: string[], dunnageKg: string, tareKg: string, maxGrossKg: string) {
  const total = cargoGrossKg.reduce((a, b) => a.plus(b), new Dec(0)).plus(dunnageKg).plus(tareKg);
  const headroom = new Dec(maxGrossKg).minus(total);
  return { vgmKg: fix(total, 2), headroomKg: fix(headroom, 2), overweight: headroom.isNegative() };
}

export interface CostLayer { quantity: string; unitCost: string }

/** FIFO issue (3.1.5): consumes the oldest layers first; returns the cost issued and the layers left. */
export function fifoIssue(layers: CostLayer[], quantity: string) {
  let need = new Dec(quantity);
  let cost = new Dec(0);
  const left: CostLayer[] = [];
  for (const layer of layers) {
    const q = new Dec(layer.quantity);
    if (need.isZero()) { left.push(layer); continue; }
    const take = Dec.min(q, need);
    cost = cost.plus(take.times(layer.unitCost));
    need = need.minus(take);
    if (q.gt(take)) left.push({ quantity: q.minus(take).toString(), unitCost: layer.unitCost });
  }
  if (need.gt(0)) throw new Error('Not enough stock in cost layers');
  return { cost: fix(cost, 2), layers: left };
}

/** Moving weighted-average unit cost after a receipt, to 4 decimals. */
export function weightedAverage(onHandQty: string, onHandUnitCost: string, inQty: string, inUnitCost: string): string {
  const q = new Dec(onHandQty).plus(inQty);
  if (q.lte(0)) return fix(new Dec(inUnitCost), 4);
  return fix(new Dec(onHandQty).times(onHandUnitCost).plus(new Dec(inQty).times(inUnitCost)).div(q), 4);
}

/** Inner dimensions (cm) and payload (kg) of common ISO containers; check the actual box before stuffing. */
export const CONTAINERS = {
  '20GP': { label: "20' standard", lengthCm: 590, widthCm: 235, heightCm: 239, payloadKg: 28_200, tareKg: 2_230 },
  '40GP': { label: "40' standard", lengthCm: 1203, widthCm: 235, heightCm: 239, payloadKg: 26_700, tareKg: 3_750 },
  '40HC': { label: "40' high cube", lengthCm: 1203, widthCm: 235, heightCm: 269, payloadKg: 26_460, tareKg: 3_900 },
} as const;
export type ContainerCode = keyof typeof CONTAINERS;

/**
 * Container loadability (3.4.5): the most cartons of one size that fit as a uniform grid in any of the six
 * orientations (or only upright when the carton must not be tipped), capped by payload. A planning
 * estimate: real stuffing loses a little to door clearance and mixed loads.
 */
export function loadability(carton: { lengthCm: number; widthCm: number; heightCm: number; grossKg: number }, code: ContainerCode, uprightOnly = false) {
  const box = CONTAINERS[code];
  const { lengthCm: l, widthCm: w, heightCm: h } = carton;
  if (![l, w, h].every((d) => d > 0) || carton.grossKg < 0) throw new Error('Carton dimensions must be above zero');
  const turns: [number, number, number][] = uprightOnly ? [[l, w, h], [w, l, h]] : [[l, w, h], [l, h, w], [w, l, h], [w, h, l], [h, l, w], [h, w, l]];
  let best = { count: 0, along: 0, across: 0, layers: 0 };
  for (const [a, b, c] of turns) {
    const along = Math.floor(box.lengthCm / a), across = Math.floor(box.widthCm / b), layers = Math.floor(box.heightCm / c);
    const count = along * across * layers;
    if (count > best.count) best = { count, along, across, layers };
  }
  const byWeight = carton.grossKg > 0 ? Math.floor(box.payloadKg / carton.grossKg) : Infinity;
  const count = Math.min(best.count, byWeight);
  const cartonCbm = (l * w * h) / 1e6;
  const boxCbm = (box.lengthCm * box.widthCm * box.heightCm) / 1e6;
  return {
    ...best, count, limitedBy: byWeight < best.count ? ('weight' as const) : ('space' as const),
    volumeUsedPct: Math.round(((count * cartonCbm) / boxCbm) * 1000) / 10,
    weightUsedPct: Math.round(((count * carton.grossKg) / box.payloadKg) * 1000) / 10,
    cargoKg: Math.round(count * carton.grossKg * 100) / 100,
  };
}
