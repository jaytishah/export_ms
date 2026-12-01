import { z } from 'zod';
import { Dec } from './money';

const trim = (d: Dec) => d.toFixed(6).replace(/\.?0+$/, '') || '0';

/* ---------- AQL sampling (3.3.4) ---------- */

/**
 * A sampling table as configuration: lot-size bands to code letters, the sample size of each letter, and for
 * each AQL the accept number per letter, or an arrow meaning "use the first plan below / above". The tenant (or
 * the buyer's quality specification) supplies the values; nothing here asserts a standard's numbers.
 */
export interface SamplingTable {
  name: string;
  letters: { maxLot: number; letter: string }[];
  sampleSize: Record<string, number>;
  /** aql → letter → accept number, or 'down' / 'up' to follow the arrow to the next letter with a plan. */
  accept: Record<string, Record<string, number | 'down' | 'up'>>;
}

export function samplingPlan(table: SamplingTable, lotSize: number, aql: string) {
  if (!Number.isInteger(lotSize) || lotSize < 1) throw new Error('Lot size must be a whole number of units');
  const band = table.letters.find((b) => lotSize <= b.maxLot) ?? table.letters[table.letters.length - 1]!;
  const column = table.accept[aql];
  if (!column) throw new Error(`AQL ${aql} is not in the ${table.name} table`);
  const order = Object.keys(table.sampleSize);
  let i = order.indexOf(band.letter);
  for (let hops = 0; hops < order.length; hops++) {
    const cell = column[order[i]!];
    if (typeof cell === 'number') {
      const letter = order[i]!;
      // A plan can ask for more units than the lot holds: then inspect every unit (100%).
      const sampleSize = Math.min(table.sampleSize[letter]!, lotSize);
      return { codeLetter: band.letter, planLetter: letter, sampleSize, accept: cell, reject: cell + 1, fullInspection: sampleSize === lotSize };
    }
    if (cell === undefined) break;
    i += cell === 'down' ? 1 : -1;
    if (i < 0 || i >= order.length) break;
  }
  throw new Error(`No sampling plan for lot ${lotSize} at AQL ${aql} in ${table.name}`);
}

export type InspectionStage = 'incoming' | 'in_process' | 'pre_shipment';
export type InspectionResult = 'pass' | 'fail' | 'hold';

/** Verdict from defects found against the plan: accept at or below Ac, reject at or above Re. Critical defects always fail. */
export function inspectionVerdict(plan: { accept: number; reject: number }, defects: { major: number; minor?: number; critical?: number },
  minorPlan?: { accept: number; reject: number }): { result: Exclude<InspectionResult, 'hold'>; reasons: string[] } {
  const reasons: string[] = [];
  if ((defects.critical ?? 0) > 0) reasons.push(`${defects.critical} critical defect(s): zero accepted`);
  if (defects.major >= plan.reject) reasons.push(`${defects.major} major defects reach the reject number ${plan.reject}`);
  if (minorPlan && (defects.minor ?? 0) >= minorPlan.reject) reasons.push(`${defects.minor} minor defects reach the reject number ${minorPlan.reject}`);
  return { result: reasons.length ? 'fail' : 'pass', reasons };
}

const count = z.coerce.number().int().min(0).max(1_000_000);
export const QcInspectionSchema = z.object({
  stage: z.enum(['incoming', 'in_process', 'pre_shipment']),
  productId: z.uuid('Choose a product'),
  locationId: z.uuid('Choose a location'),
  batch: z.string().trim().max(60).optional(),
  workOrderId: z.uuid().optional(),
  lotSize: z.coerce.number().int().min(1, 'Lot size must be at least 1').max(100_000_000),
  sampleSize: z.coerce.number().int().min(1, 'Sample at least 1 unit').max(100_000_000),
  acceptNo: count,
  critical: count.default(0), major: count.default(0), minor: count.default(0),
  note: z.string().trim().max(500).optional(),
}).refine((v) => v.sampleSize <= v.lotSize, { path: ['sampleSize'], message: 'Sample cannot exceed the lot' });
export const INSPECTION_STAGE_LABELS: Record<InspectionStage, string> = { incoming: 'Incoming', in_process: 'In process', pre_shipment: 'Pre-shipment' };

export interface QcInspectionRow {
  id: string; stage: InspectionStage; sku: string; description: string; locationName: string; batch: string | null;
  lotSize: number; sampleSize: number; acceptNo: number; critical: number; major: number; minor: number;
  result: 'pass' | 'fail'; reasons: string[]; workOrderNumber: string | null; holdId: string | null; createdAt: string;
}
export interface QcHoldRow {
  id: string; version: number; sku: string; description: string; unit: string; locationName: string; batch: string | null; reason: string;
  status: 'active' | 'released' | 'rejected'; heldQty: string; decisionNote: string | null; decidedAt: string | null; createdAt: string;
}

/* ---------- QC holds (3.3.5, BR-15) ---------- */

export const QcHoldSchema = z.object({
  productId: z.uuid('Choose a product'),
  locationId: z.uuid('Choose a location'),
  batch: z.string().trim().max(60).optional(),
  reason: z.string().trim().min(3, 'Say why the stock is on hold').max(240),
});
export const QcReleaseSchema = z.object({
  version: z.number().int().positive(),
  decision: z.enum(['release', 'reject']),
  note: z.string().trim().min(3, 'Record the decision basis (test report, CAPA reference)').max(500),
});

/**
 * Stock available to allocate (BR-15): on hand minus reservations minus anything under an active QC hold.
 * A hold without a batch covers every batch of the product at that location.
 */
export function allocatable(onHand: string, reserved: string, holds: { batch: string | null; quantity: string }[], batch: string | null) {
  const held = holds.filter((h) => h.batch === null || h.batch === batch).reduce((s, h) => s.plus(h.quantity), new Dec(0));
  const free = new Dec(onHand).minus(reserved).minus(held);
  return trim(free.lt(0) ? new Dec(0) : free);
}

/* ---------- Traceability (3.1.4) ---------- */

/** One movement edge: material (product + batch) consumed into or turned into another lot, or shipped to a party. */
export interface TraceEdge { from: string; to: string; kind: 'receipt' | 'consumed' | 'produced' | 'shipped'; ref: string }

/**
 * Walks lot genealogy. Nodes are `product:batch` keys (or `party:<id>` / `order:<id>` endpoints). Forward answers
 * "which shipments contain this lot?" (recall); backward answers "which supplier lots went into this?".
 */
export function trace(edges: TraceEdge[], start: string, direction: 'forward' | 'backward') {
  const next = new Map<string, TraceEdge[]>();
  for (const e of edges) {
    const key = direction === 'forward' ? e.from : e.to;
    next.set(key, [...(next.get(key) ?? []), e]);
  }
  const seen = new Set([start]);
  const path: (TraceEdge & { depth: number })[] = [];
  let frontier = [start];
  for (let depth = 1; frontier.length; depth++) {
    const after: string[] = [];
    for (const node of frontier) {
      for (const e of next.get(node) ?? []) {
        path.push({ ...e, depth });
        const other = direction === 'forward' ? e.to : e.from;
        if (!seen.has(other)) { seen.add(other); after.push(other); }
      }
    }
    frontier = after;
  }
  return { nodes: [...seen].filter((n) => n !== start), edges: path };
}

/* ---------- Job work (3.3.2, 3.3.3) ---------- */

/**
 * Return clocks for goods sent to a job worker (SAMPLE rule, CGST s.143: inputs 1 year, capital goods 3 years;
 * verify before go-live). Days left is negative once overdue, when the unreturned goods are deemed supplied.
 */
export function jobWorkDueOn(sentOn: string, kind: 'input' | 'capital_goods') {
  const d = new Date(`${sentOn}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + (kind === 'input' ? 1 : 3));
  return d.toISOString().slice(0, 10);
}

/**
 * Material reconciliation for a job-work order (ITC-04 working): sent = returned as processed goods (at the
 * agreed yield) + returned unprocessed + recorded wastage + still with the job worker. A shortfall beyond the
 * allowed wastage is flagged for recovery from the party.
 */
export function jobWorkReconciliation(r: { sent: string; processedReturned: string; yieldPct: string; unprocessedReturned: string; wastage: string; allowedWastagePct: string }) {
  const consumed = new Dec(r.processedReturned).div(new Dec(r.yieldPct).div(100));
  const accounted = consumed.plus(r.unprocessedReturned).plus(r.wastage);
  const withParty = new Dec(r.sent).minus(accounted);
  const allowed = new Dec(r.sent).times(r.allowedWastagePct).div(100);
  const excessWastage = new Dec(r.wastage).minus(allowed);
  return {
    inputConsumed: trim(consumed.toDecimalPlaces(6)),
    withJobWorker: trim(withParty.toDecimalPlaces(6)),
    excessWastage: excessWastage.gt(0) ? trim(excessWastage.toDecimalPlaces(6)) : '0',
    overReturned: withParty.lt(0),
  };
}

const qty = z.string().trim().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity');
const pct = z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage').refine((v) => Number(v) <= 100, 'At most 100%');
const isoDate = z.iso.date('Enter a date');

/** Job-work order (3.3.1): material sent to a job worker for a process, returned as processed goods. */
export const SaveJobWorkSchema = z.object({
  entityId: z.uuid('Choose the company'),
  partyId: z.uuid('Choose the job worker'),
  process: z.string().trim().min(2, 'Name the process').max(120),
  inputProductId: z.uuid('Choose the material sent'),
  outputProductId: z.uuid('Choose the product returned'),
  locationId: z.uuid('Choose the location material leaves from and returns to'),
  goodsKind: z.enum(['input', 'capital_goods']).default('input'),
  yieldPct: pct.refine((v) => Number(v) > 0, 'Yield must be above 0'),
  allowedWastagePct: pct.default('0'),
  ratePerUnit: z.string().trim().regex(/^\d{1,12}(\.\d{1,4})?$/, 'Enter a rate').default('0'),
  note: z.string().trim().max(500).optional(),
});
export type SaveJobWork = z.input<typeof SaveJobWorkSchema>;

export const JobWorkSendSchema = z.object({
  version: z.number().int().positive(),
  quantity: qty.refine((v) => /[1-9]/.test(v), 'Enter a quantity above zero'),
  batch: z.string().trim().max(60).optional(),
  sentOn: isoDate,
  vehicle: z.string().trim().max(40).optional(),
});
export const JobWorkReceiveSchema = z.object({
  version: z.number().int().positive(),
  processedQty: qty.default('0'),
  unprocessedQty: qty.default('0'),
  wastageQty: qty.default('0'),
  batch: z.string().trim().max(60).optional(),
  receivedOn: isoDate,
  partyChallan: z.string().trim().max(60).optional(),
}).refine((v) => [v.processedQty, v.unprocessedQty, v.wastageQty].some((q) => /[1-9]/.test(q)), { path: ['processedQty'], message: 'Enter what came back' });

export type JobWorkStatus = 'open' | 'closed';
export interface JobWorkMovement {
  id: string; kind: 'sent' | 'processed' | 'unprocessed' | 'wastage'; quantity: string; batch: string | null; challan: string | null;
  on: string; dueOn: string | null; daysLeft: number | null;
}
export interface JobWorkView {
  id: string; version: number; number: string; status: JobWorkStatus; partyId: string; partyName: string; process: string;
  inputProductId: string; inputSku: string; inputName: string; outputProductId: string; outputSku: string; outputName: string; unit: string;
  locationId: string; locationName: string; goodsKind: 'input' | 'capital_goods'; yieldPct: string; allowedWastagePct: string; ratePerUnit: string;
  note: string | null; movements: JobWorkMovement[];
  totals: { sent: string; processedReturned: string; unprocessedReturned: string; wastage: string };
  reconciliation: ReturnType<typeof jobWorkReconciliation>; amountPayable: string; overdue: boolean; createdAt: string;
}
export interface JobWorkRow {
  id: string; number: string; status: JobWorkStatus; partyName: string; process: string; inputSku: string; outputSku: string;
  sent: string; processedReturned: string; nextDue: string | null;
}
