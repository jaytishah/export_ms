import { z } from 'zod';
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

export const PackingLineSchema = z.object({
  lineId: z.uuid(), packageType: z.string().trim().min(1).max(40), packages: z.number().int().min(1).max(1_000_000_000),
  netKg: positive(6), grossKg: positive(6), cbm: positive(6),
});
export const SavePackingSchema = z.object({
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().max(240).optional(),
  lines: z.array(PackingLineSchema).min(1).max(20),
});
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

export const ExportDocumentSnapshotSchema = z.object({
  commercial: CommercialSnapshotSchema,
  order: z.object({ id: z.uuid(), number: z.string(), buyerPo: z.string().nullable() }),
  shipment: z.object({ id: z.uuid(), number: z.string(), version: z.number().int(), reason: z.string().nullable() }),
  quoteRevisionId: z.uuid(), packing: z.array(PackingLineSchema),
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
    lines: { lineId: string; sku: string; description: string; quantity: string; unit: string }[];
  };
  quote: {
    number: string; revision: number; status: QuoteStatus; reference: string | null;
    history: { revision: number; createdAt: string; total: string; currency: string }[];
    pricing: QuoteDraft; snapshot: CommercialSnapshot;
  } | null;
  proforma: { number: string; createdAt: string } | null;
  order: { number: string; buyerPo: string | null } | null;
  shipment: {
    number: string; version: number; packing: PackingLine[] | null; reason: string | null;
    defaults: PackingLine[];
    issueJob: { status: string; error: string | null } | null;
  } | null;
  documents: {
    id: string; kind: ExportDocumentKind; number: string; revision: number; sourceVersion: number;
    issuedAt: string; changes: PackingChange[]; sha256: string;
  }[];
  pendingPackingChanges: PackingChange[];
}
