import { z } from 'zod';
import { Dec } from './money';
import type { BomShape } from './production';
import { bomRequirements } from './production';

const trim = (d: Dec) => d.toFixed(6).replace(/\.?0+$/, '') || '0';
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface MrpInput {
  /** Independent demand: open sales order lines not yet shipped or reserved. */
  demands: { productId: string; quantity: string; dueOn: string; ref?: string }[];
  onHand: Record<string, string>;
  /** Open supply already on the way: PO balance or open work orders. */
  onOrder: Record<string, string>;
  bomOf: (productId: string) => BomShape | undefined;
  leadTimeDays: Record<string, number>;
  /** Minimum order quantity per product; planned orders are rounded up to it. */
  moq?: Record<string, string>;
  today: string;
}

export interface PlannedOrder {
  productId: string; action: 'make' | 'buy'; quantity: string; netRequirement: string;
  dueOn: string; startBy: string; late: boolean; level: number; refs: string[];
}

/**
 * Material requirements planning (3.2.1), single pass by low-level code: every product is netted once, after all
 * of its parents, so dependent demand from every parent is in before it is netted. Gross requirement minus on hand
 * minus on order gives net; a net shortage becomes a planned make order (it has a BOM, so its components gain
 * dependent demand due when the parent must start) or a planned buy order. Start-by = due − lead time; `late` when
 * that is already past.
 */
export function runMrp(input: MrpInput): PlannedOrder[] {
  // Low-level code: deepest level at which a product appears under any demanded product.
  const level = new Map<string, number>();
  const visit = (id: string, depth: number, path: Set<string>) => {
    if (path.has(id)) throw new Error(`BOM cycle at ${id}`);
    if ((level.get(id) ?? -1) >= depth) return;
    level.set(id, depth);
    const bom = input.bomOf(id);
    if (bom) for (const line of bom.lines) visit(line.componentId, depth + 1, new Set([...path, id]));
  };
  for (const d of input.demands) visit(d.productId, 0, new Set());

  const gross = new Map<string, { qty: Dec; dueOn: string; refs: Set<string> }>();
  const addGross = (id: string, qty: Dec, dueOn: string, refs: Iterable<string>) => {
    const g = gross.get(id) ?? { qty: new Dec(0), dueOn, refs: new Set<string>() };
    g.qty = g.qty.plus(qty);
    if (dueOn < g.dueOn) g.dueOn = dueOn;
    for (const r of refs) g.refs.add(r);
    gross.set(id, g);
  };
  for (const d of input.demands) addGross(d.productId, new Dec(d.quantity), d.dueOn, d.ref ? [d.ref] : []);

  const out: PlannedOrder[] = [];
  const order = [...level.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  for (const [id, lvl] of order) {
    const g = gross.get(id);
    if (!g) continue;
    const net = g.qty.minus(input.onHand[id] ?? '0').minus(input.onOrder[id] ?? '0');
    if (net.lte(0)) continue;
    const moq = new Dec(input.moq?.[id] ?? '0');
    const qty = moq.gt(net) ? moq : net;
    const startBy = addDays(g.dueOn, -(input.leadTimeDays[id] ?? 0));
    const bom = input.bomOf(id);
    out.push({
      productId: id, action: bom ? 'make' : 'buy', quantity: trim(qty), netRequirement: trim(net),
      dueOn: g.dueOn, startBy, late: startBy < input.today, level: lvl, refs: [...g.refs],
    });
    if (bom) for (const r of bomRequirements(bom, trim(qty))) addGross(r.componentId, new Dec(r.quantity), startBy, g.refs);
  }
  return out;
}

/**
 * Cycle / physical count variance (3.1.3): counted vs book per product, location and batch. Variances beyond the
 * tolerance (percent of book, or any variance when book is zero) need approval before they post as adjustments.
 */
export function countVariance(lines: { key: string; book: string; counted: string }[], tolerancePct = '0.5') {
  return lines.map((l) => {
    const variance = new Dec(l.counted).minus(l.book);
    const pct = new Dec(l.book).isZero() ? null : variance.div(l.book).times(100).toFixed(2);
    const needsApproval = !variance.isZero() && (pct === null || new Dec(pct).abs().gt(tolerancePct));
    return { key: l.key, variance: trim(variance), variancePct: pct, needsApproval };
  });
}

/* ---------- Count sheets (3.1.3) ---------- */

export const OpenCountSchema = z.object({
  locationId: z.uuid('Choose the location to count'),
  /** Limit the sheet to some products (a cycle count); empty counts everything in stock there. */
  productIds: z.array(z.uuid()).max(500).default([]),
  tolerancePct: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a percentage').default('0.5'),
  note: z.string().trim().max(240).optional(),
});
export const RecordCountSchema = z.object({
  version: z.number().int().positive(),
  lines: z.array(z.object({ lineId: z.uuid(), countedQty: z.string().trim().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter the counted quantity') })).min(1).max(500),
});
export const PostCountSchema = z.object({
  version: z.number().int().positive(),
  /** Required when any variance is beyond tolerance: who approved and why. */
  approvalNote: z.string().trim().max(500).optional(),
});

export interface StockCountLineView {
  id: string; productId: string; sku: string; description: string; unit: string; batch: string | null;
  bookQty: string; countedQty: string | null; variance: string | null; variancePct: string | null; needsApproval: boolean;
}
export interface StockCountView {
  id: string; version: number; status: 'open' | 'posted' | 'cancelled'; locationId: string; locationName: string; tolerancePct: string;
  note: string | null; approvalNote: string | null; postedAt: string | null; createdAt: string; lines: StockCountLineView[];
  summary: { lines: number; counted: number; withVariance: number; needApproval: number };
}
export interface StockCountRow {
  id: string; status: 'open' | 'posted' | 'cancelled'; locationName: string; lines: number; counted: number; createdAt: string; postedAt: string | null;
}
