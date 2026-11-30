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
}

export interface PurchaseOrderRow {
  id: string; number: string; status: PurchaseStatus; supplierName: string; salesOrderNumber: string | null;
  expectedDate: string; total: string; createdAt: string;
}
