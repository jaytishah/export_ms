import { z } from 'zod';
import type { IncentiveEstimate } from './incentives';
import { Dec } from './money';

const unsigned = (scale: number) => z.string().trim()
  .regex(/^\d{1,12}(\.\d+)?$/, 'Enter a non-negative decimal with up to 12 whole digits')
  .refine((value) => (value.split('.')[1]?.length ?? 0) <= scale, `At most ${scale} decimal places`);
const positive = (scale: number) => unsigned(scale).refine((value) => /[1-9]/.test(value), 'Enter a value greater than zero');
const percent = z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a percentage below 100');

export const QuoteDraftSchema = z.object({
  expectedRevision: z.number().int().nonnegative(),
  entityId: z.uuid(), currencyId: z.uuid(), incotermId: z.uuid(),
  namedPlace: z.string().trim().min(2).max(160),
  paymentTerms: z.string().trim().min(2).max(400),
  validUntil: z.iso.date(),
  fxRate: positive(6), fxBufferPct: percent, marginPct: percent,
  freightInr: unsigned(4), insuranceInr: unsigned(4),
  /** GST treatment of the export supply: under LUT (zero-rated, no IGST) or on payment of IGST. */
  taxTreatment: z.enum(['lut', 'igst']),
  igstPct: percent.optional(),
  /** Required when revising an accepted quotation: the order amendment the buyer asked for. */
  amendmentReason: z.string().trim().max(240).optional(),
  lines: z.array(z.object({ lineId: z.uuid(), unitCostInr: positive(4) })).min(1).max(20),
});
export type QuoteDraft = z.infer<typeof QuoteDraftSchema>;

export const QuoteCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), revision: z.number().int().positive() }),
  z.object({ action: z.literal('mark_sent'), revision: z.number().int().positive() }),
  z.object({ action: z.literal('accept'), revision: z.number().int().positive(), reference: z.string().trim().min(2).max(160) }),
]);
export type QuoteCommand = z.infer<typeof QuoteCommandSchema>;
export type QuoteStatus = 'draft' | 'approved' | 'sent' | 'accepted';

export const ConfirmOrderSchema = z.object({ buyerPo: z.string().trim().max(120).optional() });

export const MILESTONE_KINDS = { advance: 'Advance (TT)', tt: 'Balance by TT', cad: 'Cash against documents', lc: 'Letter of credit', da: 'Documents against acceptance' } as const;
export const MILESTONE_TRIGGERS = { order: 'after order', dispatch: 'after dispatch', bl: 'after bill of lading' } as const;
export const MilestoneSchema = z.object({
  kind: z.enum(Object.keys(MILESTONE_KINDS) as [keyof typeof MILESTONE_KINDS, ...(keyof typeof MILESTONE_KINDS)[]]),
  pct: z.string().trim().regex(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/, 'Enter a share from 0.01 to 100').refine((v) => /[1-9]/.test(v), 'Enter a share above 0'),
  trigger: z.enum(Object.keys(MILESTONE_TRIGGERS) as [keyof typeof MILESTONE_TRIGGERS, ...(keyof typeof MILESTONE_TRIGGERS)[]]),
  days: z.number().int().min(0).max(365),
});
export type Milestone = z.infer<typeof MilestoneSchema>;
export const SaveMilestonesSchema = z.object({
  expectedVersion: z.number().int().positive(),
  milestones: z.array(MilestoneSchema).min(1).max(6),
}).refine((v) => Dec.sum(...v.milestones.map((m) => m.pct)).eq(100), { message: 'Milestone shares must add up to 100%', path: ['milestones'] });
export const DEFAULT_MILESTONES: Milestone[] = [
  { kind: 'advance', pct: '30', trigger: 'order', days: 7 },
  { kind: 'cad', pct: '70', trigger: 'bl', days: 0 },
];

/** Splits the order total by share; the last milestone takes the rounding difference so amounts sum exactly. */
export function milestoneAmounts(total: string, decimals: number, milestones: Pick<Milestone, 'pct'>[]): string[] {
  const amounts = milestones.map((m) => new Dec(total).times(m.pct).div(100).toFixed(decimals));
  if (amounts.length) amounts[amounts.length - 1] = new Dec(total).minus(Dec.sum(...amounts.slice(0, -1))).toFixed(decimals);
  return amounts;
}

const optionalDate = z.iso.date().optional().or(z.literal(''));
export const OrderTermsSchema = z.object({
  expectedVersion: z.number().int().positive(),
  loadingPortId: z.uuid('Choose the port of loading'),
  dischargePortId: z.uuid('Choose the port of discharge'),
  finalDestination: z.string().trim().min(2, 'Enter the final destination').max(160),
  latestShipment: optionalDate,
  partialShipment: z.boolean(),
  transhipment: z.boolean(),
  tolerancePct: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a tolerance below 100%'),
  inspection: z.string().trim().max(160).optional(),
  /** Clause library entries (terms of kind `clause`) printed on the sales contract, in this order. */
  clauseIds: z.array(z.uuid()).max(20),
});
export type OrderTermsInput = z.infer<typeof OrderTermsSchema>;
export type OrderTerms = Omit<OrderTermsInput, 'expectedVersion' | 'latestShipment' | 'inspection'> & { latestShipment: string | null; inspection: string | null };

/** Order terms as printed: port names resolved at issue so later master edits never change an issued document. */
export const TermsSnapshotSchema = z.object({
  loadingPort: z.string(), dischargePort: z.string(), finalDestination: z.string(), countryOfOrigin: z.string(),
  latestShipment: z.string().nullable(), partialShipment: z.boolean(), transhipment: z.boolean(),
  tolerancePct: z.string(), inspection: z.string().nullable(),
});
export type TermsSnapshot = z.infer<typeof TermsSnapshotSchema>;

export const PackingLineSchema = z.object({
  lineId: z.uuid(), packageType: z.string().trim().min(1).max(40), packages: z.number().int().min(1).max(1_000_000_000),
  netKg: positive(6), grossKg: positive(6), cbm: positive(6),
});
export const SavePackingSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().max(240).optional(),
  /** Shipping marks painted on each package, printed under "Marks & Nos." */
  marks: z.string().trim().max(400).optional(),
  lines: z.array(PackingLineSchema).min(1).max(20),
});

/** Package number series: lines are numbered consecutively in order (1–1000, 1001–1200, …). */
export function packageRanges(packing: Pick<PackingLine, 'lineId' | 'packages'>[]) {
  let next = 1;
  return packing.map(({ lineId, packages }) => {
    const range = { lineId, from: next, to: next + packages - 1 };
    next += packages;
    return range;
  });
}
export type PackingLine = z.infer<typeof PackingLineSchema>;

const Party = z.object({ id: z.uuid(), name: z.string(), address: z.string() });
export const CommercialSnapshotSchema = z.object({
  exporter: Party.extend({ iec: z.string() }), buyer: Party.extend({ country: z.string() }),
  currency: z.object({ id: z.uuid(), code: z.string(), decimals: z.number().int().min(0).max(4) }),
  incoterm: z.object({ id: z.uuid(), code: z.string() }),
  namedPlace: z.string(), paymentTerms: z.string(), validUntil: z.iso.date(),
  lines: z.array(z.object({
    lineId: z.uuid(), productId: z.uuid(), sku: z.string(), description: z.string(), hsCode: z.string(),
    quantity: positive(6), unit: z.string(), unitPrice: z.string(), amount: z.string(),
  })).min(1).max(20),
  total: z.string(),
});
export type CommercialSnapshot = z.infer<typeof CommercialSnapshotSchema>;

export const TaxSnapshotSchema = z.discriminatedUnion('treatment', [
  z.object({ treatment: z.literal('lut'), gstin: z.string(), lutArn: z.string(), lutFy: z.string() }),
  z.object({ treatment: z.literal('igst'), gstin: z.string(), ratePct: z.string(), fxRate: z.string(), taxableInr: z.string(), igstInr: z.string() }),
]);
export type TaxSnapshot = z.infer<typeof TaxSnapshotSchema>;

/** IGST on an export paid with tax: INR taxable value at the quote's exchange rate, rounded to paise. */
export function igstAmounts(total: string, fxRate: string, ratePct: string) {
  const taxable = new Dec(total).times(fxRate).toFixed(2);
  return { taxableInr: taxable, igstInr: new Dec(taxable).times(ratePct).div(100).toFixed(2) };
}

/** Who signs and where the buyer pays: the exporter's first signatory and default bank account (D-48). */
export const IssuerSchema = z.object({
  signatory: z.object({ name: z.string(), designation: z.string().nullable() }).nullable(),
  bank: z.object({
    bankName: z.string(), branch: z.string().nullable(), accountNo: z.string(), ifsc: z.string().nullable(),
    swift: z.string().nullable(), adCode: z.string().nullable(),
  }).nullable(),
});
export type Issuer = z.infer<typeof IssuerSchema>;

export const ExportDocumentSnapshotSchema = z.object({
  commercial: CommercialSnapshotSchema,
  order: z.object({ id: z.uuid(), number: z.string(), buyerPo: z.string().nullable(), terms: TermsSnapshotSchema }),
  shipment: z.object({ id: z.uuid(), number: z.string(), version: z.number().int(), reason: z.string().nullable(), marks: z.string().nullable() }),
  quoteRevisionId: z.uuid(), packing: z.array(PackingLineSchema),
  tax: TaxSnapshotSchema,
  issuer: IssuerSchema,
});
export type ExportDocumentSnapshot = z.infer<typeof ExportDocumentSnapshotSchema>;
export type ExportDocumentKind = 'commercial_invoice' | 'packing_list';
export const EXPORT_DOCUMENT_LABELS = { commercial_invoice: 'Commercial invoice', packing_list: 'Packing list' } as const;

export type PackingChange = { lineId: string; field: string; before: string; after: string };

export function packingChanges(before: PackingLine[], after: PackingLine[]): PackingChange[] {
  const original = new Map(before.map((line) => [line.lineId, line]));
  const fields = ['packageType', 'packages', 'netKg', 'grossKg', 'cbm'] as const;
  return after.flatMap((line) => {
    const previous = original.get(line.lineId);
    if (!previous) return [];
    return fields.filter((field) => String(previous[field]) !== String(line[field]))
      .map((field) => ({ lineId: line.lineId, field, before: String(previous[field]), after: String(line[field]) }));
  });
}

export function priceQuote(
  quantities: { lineId: string; quantity: string }[],
  draft: Pick<QuoteDraft, 'fxRate' | 'fxBufferPct' | 'marginPct' | 'freightInr' | 'insuranceInr' | 'lines'>,
  currencyDecimals: number,
) {
  const unitCosts = new Map(draft.lines.map(({ lineId, unitCostInr }) => [lineId, unitCostInr]));
  const costs = quantities.map(({ lineId, quantity }) => new Dec(unitCosts.get(lineId)!).times(quantity));
  const goodsCost = Dec.sum(...costs);
  const charges = new Dec(draft.freightInr).plus(draft.insuranceInr);
  const effectiveRate = new Dec(draft.fxRate).times(new Dec(100).minus(draft.fxBufferPct)).div(100);
  const costShare = new Dec(100).minus(draft.marginPct).div(100);
  const lines = quantities.map(({ lineId, quantity }, index) => {
    const lineCost = costs[index]!;
    const withCharges = lineCost.plus(charges.times(lineCost.div(goodsCost)));
    const unitPrice = withCharges.div(quantity).div(effectiveRate).div(costShare).toFixed(4);
    return { lineId, unitPrice, amount: new Dec(unitPrice).times(quantity).toFixed(currencyDecimals) };
  });
  const total = Dec.sum(...lines.map((line) => line.amount));
  return {
    lines, total: total.toFixed(currencyDecimals), costInr: goodsCost.plus(charges).toFixed(2),
    totalInr: total.times(draft.fxRate).toFixed(2),
  };
}

export function defaultPacking(line: { lineId: string; quantity: string }, config: {
  packageType: string; unitsPerPack: string; netPerPack: string; tarePerPack: string;
  lengthCm: string; widthCm: string; heightCm: string;
}): PackingLine | null {
  const units = new Dec(config.unitsPerPack);
  if (units.lte(0)) return null;
  const filled = new Dec(line.quantity).div(units);
  const packages = filled.ceil();
  const net = new Dec(config.netPerPack).times(filled);
  const gross = net.plus(new Dec(config.tarePerPack).times(packages));
  const cbm = new Dec(config.lengthCm).times(config.widthCm).times(config.heightCm).times(packages).div(1_000_000);
  const parsed = PackingLineSchema.safeParse({
    lineId: line.lineId, packageType: config.packageType, packages: packages.toNumber(),
    netKg: net.toFixed(6), grossKg: gross.toFixed(6), cbm: cbm.toFixed(6),
  });
  return parsed.success && gross.gte(net) ? parsed.data : null;
}

export interface TradeWorkspace {
  enquiry: {
    id: string; title: string; buyerName: string; ownerId: string;
    currencyId: string | null; incotermId: string | null; paymentTerms: string | null;
    lines: { lineId: string; productId: string; sku: string; description: string; quantity: string; unit: string }[];
  };
  quote: {
    number: string; revision: number; status: QuoteStatus; reference: string | null;
    history: { revision: number; createdAt: string; total: string; currency: string; amendmentReason: string | null }[];
    /** Revision the pro forma and order currently follow; differs from `revision` while an amendment is pending. */
    orderRevision: number | null;
    pricing: QuoteDraft; snapshot: CommercialSnapshot;
    /** Rules this revision breaches; approving it needs `sales.approve_exception`. */
    approvalExceptions: string[];
    /** RoDTEP and drawback estimate at today's effective-dated rates (6.4.1). */
    incentives: IncentiveEstimate;
  } | null;
  proforma: { number: string; createdAt: string } | null;
  order: {
    id: string; number: string; buyerPo: string | null; version: number; currency: string; milestones: (Milestone & { amount: string })[];
    terms: OrderTerms | null; printedTerms: TermsSnapshot | null;
  } | null;
  shipment: {
    number: string; version: number; packing: PackingLine[] | null; reason: string | null; marks: string | null;
    defaults: PackingLine[];
    issueJob: { status: string; error: string | null } | null;
  } | null;
  documents: {
    id: string; kind: ExportDocumentKind; number: string; revision: number; sourceVersion: number;
    issuedAt: string; changes: PackingChange[]; sha256: string;
  }[];
  pendingPackingChanges: PackingChange[];
}

/**
 * Cross-checks the commercial invoice against the packing list before issue (validator v1).
 * Returns plain-language problems; an empty list means the pair is consistent.
 */
export function checkExportDocuments(snapshot: ExportDocumentSnapshot): string[] {
  const { commercial, packing, tax } = snapshot;
  const issues: string[] = [];
  const packed = new Map(packing.map((line) => [line.lineId, line]));
  const invoiced = new Set(commercial.lines.map((line) => line.lineId));
  for (const line of commercial.lines) {
    const pack = packed.get(line.lineId);
    if (!pack) issues.push(`${line.sku} is on the invoice but not on the packing list`);
    else if (new Dec(pack.grossKg).lt(pack.netKg)) issues.push(`${line.sku} gross weight is less than its net weight`);
    if (!/^\d{8}$/.test(line.hsCode)) issues.push(`${line.sku} needs an 8-digit ITC-HS code`);
    const amount = new Dec(line.unitPrice).times(line.quantity).toFixed(commercial.currency.decimals);
    if (amount !== new Dec(line.amount).toFixed(commercial.currency.decimals)) issues.push(`${line.sku} amount does not equal quantity × unit price`);
  }
  for (const line of packing) if (!invoiced.has(line.lineId)) issues.push('The packing list has a line that is not on the invoice');
  const sum = Dec.sum(...commercial.lines.map((line) => line.amount)).toFixed(commercial.currency.decimals);
  if (sum !== new Dec(commercial.total).toFixed(commercial.currency.decimals)) issues.push('The invoice total does not equal the sum of its lines');
  if (tax.treatment === 'igst') {
    const expected = igstAmounts(commercial.total, tax.fxRate, tax.ratePct);
    if (expected.igstInr !== tax.igstInr || expected.taxableInr !== tax.taxableInr) issues.push('The IGST amount does not match the invoice value');
  }
  return issues;
}

export interface QuoteListRow {
  enquiryId: string; enquiryTitle: string; number: string; revision: number; status: QuoteStatus; buyerName: string;
  total: string; currency: string; validUntil: string; updatedAt: string;
}

export interface OrderListRow {
  enquiryId: string; number: string; buyerName: string; buyerPo: string | null; proformaNumber: string;
  total: string; currency: string; shipmentNumber: string | null; termsSet: boolean; milestones: number;
  amendmentPending: boolean; createdAt: string; documents: 'not_issued' | 'current' | 'stale';
}

export interface BuyerTradeSummary {
  enquiries: number; openQuotes: number; orders: number; lastOrderAt: string | null;
  orderValue: { currency: string; total: string }[];
}

/** Why a quotation revision needs exception approval under the workspace rules; empty means normal approval. */
export function approvalExceptions(
  pricing: Pick<QuoteDraft, 'marginPct' | 'fxRate'>, total: string,
  rules: { marginFloorPct?: string; valueLimitInr?: string } | undefined,
): string[] {
  const reasons: string[] = [];
  if (rules?.marginFloorPct && new Dec(pricing.marginPct).lt(rules.marginFloorPct)) {
    reasons.push(`Margin ${pricing.marginPct}% is below the ${rules.marginFloorPct}% floor`);
  }
  const valueInr = new Dec(total).times(pricing.fxRate);
  if (rules?.valueLimitInr && valueInr.gt(rules.valueLimitInr)) {
    reasons.push(`Value INR ${valueInr.toFixed(2)} is above the INR ${new Dec(rules.valueLimitInr).toFixed(2)} limit`);
  }
  return reasons;
}

export interface SalesOverview {
  pipeline: { currency: string; open: string; weighted: string }[];
  quotes: { awaitingApproval: number; expiringSoon: number; expired: number };
  orders: { termsMissing: number; noPaymentPlan: number; documentsNotIssued: number; documentsStale: number; amendmentsPending: number };
  /** Deal count per configured stage, in board order; deals without a stage count in the first open stage. */
  stages: { name: string; outcome: 'open' | 'won' | 'lost'; deals: number }[];
  quoteStatus: Record<QuoteStatus, number>;
}

export interface DocumentListRow {
  revisionId: string; enquiryId: string; kind: ExportDocumentKind; number: string; revision: number; latest: boolean;
  current: boolean; shipmentNumber: string; orderNumber: string; buyerName: string; issuedAt: string;
}
