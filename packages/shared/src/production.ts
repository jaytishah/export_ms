import { z } from 'zod';
import { Dec } from './money';

const qty = (label: string) => z.string().trim()
  .regex(/^\d{1,12}(\.\d{1,6})?$/, `Enter ${label} with up to 6 decimal places`);
const positive = (label: string) => qty(label).refine((v) => /[1-9]/.test(v), `Enter ${label} above zero`);
const pct = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a percentage below 100 with up to 2 decimals');
const trimQty = (d: Dec) => d.toFixed(6).replace(/\.?0+$/, '') || '0';

/* ---------- Bills of materials (3.2.2) ---------- */

export const BomLineSchema = z.object({
  componentId: z.uuid('Choose a component'),
  quantity: positive('a quantity'),
  scrapPct: pct.default('0'),
  substituteId: z.uuid().optional().or(z.literal('')),
});
export const SaveBomSchema = z.object({
  productId: z.uuid('Choose the product this BOM makes'),
  outputQty: positive('the output quantity'),
  scrapPct: pct.default('0'),
  note: z.string().trim().max(500).optional(),
  lines: z.array(BomLineSchema).min(1, 'Add at least one component').max(100),
}).superRefine((bom, issue) => {
  const seen = new Set<string>();
  bom.lines.forEach((line, i) => {
    if (line.componentId === bom.productId) issue.addIssue({ code: 'custom', path: ['lines', i, 'componentId'], message: 'A product cannot be its own component' });
    if (seen.has(line.componentId)) issue.addIssue({ code: 'custom', path: ['lines', i, 'componentId'], message: 'Component listed twice' });
    if (line.substituteId && line.substituteId === line.componentId) issue.addIssue({ code: 'custom', path: ['lines', i, 'substituteId'], message: 'A substitute must be a different product' });
    seen.add(line.componentId);
  });
});
export type SaveBom = z.infer<typeof SaveBomSchema>;
export type BomStatus = 'draft' | 'active' | 'superseded';

export interface BomView {
  id: string; productId: string; sku: string; description: string; unit: string; version: number; status: BomStatus;
  outputQty: string; scrapPct: string; note: string | null; createdAt: string;
  lines: { componentId: string; sku: string; description: string; unit: string; quantity: string; scrapPct: string; substituteId: string | null; substituteSku: string | null; hasBom: boolean }[];
}

/** Minimal BOM shape the planners need. */
export interface BomShape { outputQty: string; scrapPct?: string; lines: { componentId: string; quantity: string; scrapPct?: string }[] }

/**
 * Component quantities for making `make` units: per-line quantity scaled from the BOM's output quantity,
 * grossed up by the line scrap norm and the header (process) scrap norm. Rounded up at 6 dp so
 * the shop floor is never short by a rounding fraction.
 */
export function bomRequirements(bom: BomShape, make: string) {
  const factor = new Dec(make).div(bom.outputQty).times(new Dec(1).plus(new Dec(bom.scrapPct ?? '0').div(100)));
  return bom.lines.map((line) => ({
    componentId: line.componentId,
    quantity: trimQty(new Dec(line.quantity).times(factor).times(new Dec(1).plus(new Dec(line.scrapPct ?? '0').div(100)))
      .toDecimalPlaces(6, Dec.ROUND_UP)),
  }));
}

/**
 * Multi-level explosion: walks active BOMs down to bought-in items and sums them. Sub-assemblies that have
 * their own BOM are listed in `made` (what has to be produced first, deepest first) and exploded further.
 * Throws on a cycle (A uses B uses A), which would otherwise recurse forever.
 */
export function explodeBom(productId: string, make: string, bomOf: (productId: string) => BomShape | undefined) {
  const bought = new Map<string, Dec>();
  const made = new Map<string, Dec>();
  const depth = new Map<string, number>();
  const walk = (id: string, quantity: string, path: string[], level: number) => {
    const bom = bomOf(id);
    if (!bom) { bought.set(id, (bought.get(id) ?? new Dec(0)).plus(quantity)); return; }
    if (path.includes(id)) throw new Error(`BOM cycle: ${[...path, id].join(' → ')}`);
    if (level > 0) {
      made.set(id, (made.get(id) ?? new Dec(0)).plus(quantity));
      depth.set(id, Math.max(depth.get(id) ?? 0, level));
    }
    for (const r of bomRequirements(bom, quantity)) walk(r.componentId, r.quantity, [...path, id], level + 1);
  };
  walk(productId, make, [], 0);
  const list = (m: Map<string, Dec>) => [...m.entries()].map(([id, q]) => ({ productId: id, quantity: trimQty(q) }));
  return {
    bought: list(bought),
    made: list(made).sort((a, b) => (depth.get(b.productId) ?? 0) - (depth.get(a.productId) ?? 0)),
  };
}

/* ---------- Work orders (3.2.4, 3.2.5, 3.2.6) ---------- */

export type WorkOrderStatus = 'draft' | 'released' | 'completed' | 'cancelled';
export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  draft: 'Draft', released: 'Released to floor', completed: 'Completed', cancelled: 'Cancelled',
};

export const SaveWorkOrderSchema = z.object({
  entityId: z.uuid('Choose the producing entity'),
  productId: z.uuid('Choose what to make'),
  locationId: z.uuid('Choose the plant'),
  plannedQty: positive('the planned quantity'),
  dueOn: z.iso.date('Choose a due date'),
  salesOrderId: z.uuid().optional().or(z.literal('')),
  note: z.string().trim().max(500).optional(),
});
export type SaveWorkOrder = z.infer<typeof SaveWorkOrderSchema>;

export const WorkOrderCommandSchema = z.object({
  action: z.enum(['release', 'cancel']),
  version: z.number().int().positive(),
  reason: z.string().trim().max(240).optional(),
}).refine((c) => c.action !== 'cancel' || !!c.reason, { path: ['reason'], message: 'Say why the work order is cancelled' });

export const MaterialIssueSchema = z.object({
  version: z.number().int().positive(),
  lines: z.array(z.object({
    productId: z.uuid('Choose a material'),
    quantity: positive('a quantity'),
    batch: z.string().trim().max(60).optional(),
  })).min(1).max(100),
});
export type MaterialIssue = z.infer<typeof MaterialIssueSchema>;

export const ProductionReportSchema = z.object({
  version: z.number().int().positive(),
  producedQty: qty('the good quantity'),
  scrapQty: qty('the scrap quantity').default('0'),
  batch: z.string().trim().max(60).optional(),
  scrapReason: z.string().trim().max(240).optional(),
  /** Close the work order with this report. */
  complete: z.boolean().default(false),
}).refine((r) => /[1-9]/.test(r.producedQty) || /[1-9]/.test(r.scrapQty), { path: ['producedQty'], message: 'Report a good or a scrap quantity' })
  .refine((r) => !/[1-9]/.test(r.scrapQty) || !!r.scrapReason, { path: ['scrapReason'], message: 'Say why there was scrap' });
export type ProductionReport = z.infer<typeof ProductionReportSchema>;

/**
 * Yield review (BR-17): good output against the input-equivalent quantity (good + scrap) and against plan.
 * Flagged when yield falls below the tolerance, so a supervisor looks at it before closing.
 */
export function yieldReport(plannedQty: string, producedQty: string, scrapQty: string, minYieldPct = '95') {
  const attempted = new Dec(producedQty).plus(scrapQty);
  const yieldPct = attempted.gt(0) ? new Dec(producedQty).div(attempted).times(100).toFixed(2) : '0.00';
  return {
    yieldPct,
    planAttainmentPct: new Dec(producedQty).div(plannedQty).times(100).toFixed(2),
    flagged: attempted.gt(0) && new Dec(yieldPct).lt(minYieldPct),
  };
}

/**
 * Production cost roll-up (3.2.6): material issued at its unit cost plus conversion cost, spread over good
 * output only, so scrap raises the unit cost rather than disappearing. Money in INR to paise; unit cost to 4 dp.
 */
export function costRollup(issues: { quantity: string; unitCost: string }[], conversionCost: string, producedQty: string) {
  const material = Dec.sum(new Dec(0), ...issues.map((i) => new Dec(i.quantity).times(i.unitCost))).toDecimalPlaces(2);
  const total = material.plus(conversionCost);
  return {
    material: material.toFixed(2),
    conversion: new Dec(conversionCost).toFixed(2),
    total: total.toFixed(2),
    unitCost: new Dec(producedQty).gt(0) ? total.div(producedQty).toFixed(4) : null,
  };
}

export interface WorkOrderView {
  id: string; version: number; number: string; status: WorkOrderStatus; entityId: string;
  productId: string; sku: string; description: string; unit: string;
  bomId: string; bomVersion: number; locationId: string; locationName: string;
  plannedQty: string; producedQty: string; scrapQty: string; dueOn: string; note: string | null; cancelReason: string | null;
  salesOrder: { id: string; number: string } | null;
  materials: { productId: string; sku: string; description: string; unit: string; requiredQty: string; issuedQty: string; shortQty: string }[];
  reports: { id: string; producedQty: string; scrapQty: string; batch: string | null; scrapReason: string | null; createdBy: string | null; createdAt: string }[];
  yield: ReturnType<typeof yieldReport>;
  createdAt: string;
}

export interface WorkOrderRow {
  id: string; number: string; status: WorkOrderStatus; sku: string; description: string; plannedQty: string; producedQty: string;
  dueOn: string; locationName: string; salesOrderNumber: string | null;
}
