import { z } from 'zod';
import { Dec } from './money';

export type PurchaseStatus = 'draft' | 'approved' | 'sent' | 'closed' | 'cancelled';
export const PURCHASE_STATUS_LABELS: Record<PurchaseStatus, string> = {
  draft: 'Draft', approved: 'Approved', sent: 'Sent to supplier', closed: 'Closed', cancelled: 'Cancelled',
};

const amount = (scale: number, label: string) => z.string().trim()
  .regex(new RegExp(`^\\d{1,12}(\\.\\d{1,${scale}})?$`), `Enter ${label} with up to ${scale} decimal places`);

export const PurchaseLineSchema = z.object({
  productId: z.uuid('Choose a product'),
  quantity: amount(6, 'a quantity').refine((v) => /[1-9]/.test(v), 'Enter a quantity above zero'),
  unitPrice: amount(4, 'a price'),
  gstPct: z.string().trim().regex(/^(0|5|12|18|28|0\.1|0\.25|3|1\.5)$/, 'Use a GST slab: 0, 0.1, 0.25, 1.5, 3, 5, 12, 18 or 28'),
});
export type PurchaseLine = z.infer<typeof PurchaseLineSchema>;

export const SavePurchaseOrderSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  entityId: z.uuid('Choose the buying entity'),
  supplierId: z.uuid('Choose a supplier'),
  salesOrderId: z.uuid().optional().or(z.literal('')),
  deliveryLocationId: z.uuid('Choose where goods are delivered'),
  expectedDate: z.iso.date('Choose the expected delivery date'),
  terms: z.string().trim().max(1000).optional(),
  lines: z.array(PurchaseLineSchema).min(1).max(50),
});
export type SavePurchaseOrder = z.infer<typeof SavePurchaseOrderSchema>;

export const PurchaseCommandSchema = z.object({
  action: z.enum(['approve', 'mark_sent', 'close', 'cancel']),
  version: z.number().int().positive(),
  reason: z.string().trim().max(240).optional(),
});

/** Line and order totals in INR: taxable value, GST and gross, each rounded to paise per line then summed. */
export function purchaseTotals(lines: Pick<PurchaseLine, 'quantity' | 'unitPrice' | 'gstPct'>[]) {
  const rows = lines.map((line) => {
    const taxable = new Dec(line.quantity).times(line.unitPrice).toFixed(2);
    const gst = new Dec(taxable).times(line.gstPct).div(100).toFixed(2);
    return { taxable, gst, total: new Dec(taxable).plus(gst).toFixed(2) };
  });
  const sum = (key: 'taxable' | 'gst' | 'total') => Dec.sum(...rows.map((row) => row[key])).toFixed(2);
  return { lines: rows, taxable: sum('taxable'), gst: sum('gst'), total: sum('total') };
}

export interface PurchaseOrderView {
  id: string; version: number; number: string; status: PurchaseStatus; entityId: string; entityName: string;
  supplierId: string; supplierName: string; supplierGstin: string | null;
  salesOrder: { id: string; number: string; enquiryId: string } | null;
  deliveryLocationId: string; deliveryLocation: string; expectedDate: string; terms: string | null; cancelReason: string | null;
  lines: (PurchaseLine & { lineId: string; sku: string; description: string; unit: string; taxable: string; gst: string; total: string; receivedQty: string })[];
  taxable: string; gst: string; total: string; createdAt: string;
  receipts: GoodsReceiptView[];
}

export interface PurchaseOrderRow {
  id: string; number: string; status: PurchaseStatus; supplierName: string; salesOrderNumber: string | null;
  expectedDate: string; total: string; createdAt: string;
}

const qty = z.string().trim().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity with up to six decimal places');

/** Goods receipt against a purchase order: what arrived, what passed inspection, and why the rest was rejected. */
export const GoodsReceiptSchema = z.object({
  poVersion: z.number().int().positive(),
  receivedOn: z.iso.date('Choose the receipt date'),
  supplierChallan: z.string().trim().max(60).optional(),
  lines: z.array(z.object({
    poLineId: z.uuid(),
    receivedQty: qty,
    acceptedQty: qty,
    rejectReason: z.string().trim().max(240).optional(),
    batch: z.string().trim().max(60).optional(),
  })).min(1).max(50),
}).superRefine((value, issue) => {
  value.lines.forEach((line, i) => {
    if (new Dec(line.acceptedQty).gt(line.receivedQty)) issue.addIssue({ code: 'custom', path: ['lines', i, 'acceptedQty'], message: 'Cannot accept more than was received' });
    if (new Dec(line.acceptedQty).lt(line.receivedQty) && !line.rejectReason) issue.addIssue({ code: 'custom', path: ['lines', i, 'rejectReason'], message: 'Give a reason for the rejected quantity' });
  });
  if (value.lines.every((line) => !/[1-9]/.test(line.receivedQty))) issue.addIssue({ code: 'custom', path: ['lines'], message: 'Receive at least one line' });
});
export type GoodsReceiptInput = z.infer<typeof GoodsReceiptSchema>;

export interface GoodsReceiptView {
  id: string; number: string; receivedOn: string; supplierChallan: string | null; locationName: string; createdAt: string;
  lines: { sku: string; unit: string; receivedQty: string; acceptedQty: string; rejectedQty: string; rejectReason: string | null; batch: string | null }[];
}

export interface StockBalance {
  productId: string; sku: string; description: string; unit: string; locationId: string; locationName: string; batch: string | null; quantity: string;
  /** Held for sales orders; available = quantity − reserved. */
  reserved: string; available: string;
}

/** A product whose stock on hand plus open purchase orders has fallen below its reorder level (3.1.7). */
export interface ReorderSuggestion {
  productId: string; sku: string; description: string; unit: string;
  onHand: string; onOrder: string; reorderLevel: string; suggestedQty: string;
}

const signedQty = z.string().trim().regex(/^-?\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity, negative to reduce stock').refine((v) => /[1-9]/.test(v), 'Enter a quantity other than zero');

export const StockAdjustmentSchema = z.object({
  productId: z.uuid(), locationId: z.uuid(), batch: z.string().trim().max(60).optional(),
  quantity: signedQty, reason: z.string().trim().min(3, 'Give the reason for the adjustment').max(240),
});
export const StockTransferSchema = z.object({
  productId: z.uuid(), fromLocationId: z.uuid(), toLocationId: z.uuid(), batch: z.string().trim().max(60).optional(),
  quantity: z.string().trim().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity').refine((v) => /[1-9]/.test(v), 'Enter a quantity above zero'),
  note: z.string().trim().max(240).optional(),
}).refine((v) => v.fromLocationId !== v.toLocationId, { message: 'Choose a different destination', path: ['toLocationId'] });

export const StockReservationSchema = z.object({
  salesOrderId: z.uuid(), productId: z.uuid(), locationId: z.uuid(), batch: z.string().trim().max(60).optional(),
  quantity: z.string().trim().regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity').refine((v) => /[1-9]/.test(v), 'Enter a quantity above zero'),
});

export interface StockReservationView {
  id: string; salesOrderId: string; salesOrderNumber: string; productId: string; sku: string; locationName: string; batch: string | null;
  quantity: string; createdBy: string | null; createdAt: string;
}

export interface StockMovement {
  id: string; kind: 'receipt' | 'adjustment' | 'issue' | 'transfer' | 'production' | 'job_work'; quantity: string; batch: string | null; locationName: string;
  note: string | null; reference: string | null; createdBy: string | null; createdAt: string;
}
