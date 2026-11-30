import { describe, expect, it } from 'vitest';
import { PurchaseLineSchema, purchaseTotals } from './purchasing';

describe('purchase order maths', () => {
  it('rounds each line to paise before summing taxable value, GST and total', () => {
    expect(purchaseTotals([
      { quantity: '3', unitPrice: '33.3333', gstPct: '18' },
      { quantity: '1000', unitPrice: '12.5', gstPct: '5' },
      { quantity: '2.5', unitPrice: '10', gstPct: '0.1' },
    ])).toEqual({
      lines: [
        { taxable: '100.00', gst: '18.00', total: '118.00' },
        { taxable: '12500.00', gst: '625.00', total: '13125.00' },
        { taxable: '25.00', gst: '0.03', total: '25.03' },
      ],
      taxable: '12625.00', gst: '643.03', total: '13268.03',
    });
  });

  it('accepts only GST slabs and positive quantities', () => {
    const line = { productId: '0195f2a0-0000-7000-8000-000000000001', quantity: '10', unitPrice: '5.25' };
    expect(PurchaseLineSchema.safeParse({ ...line, gstPct: '18' }).success).toBe(true);
    expect(PurchaseLineSchema.safeParse({ ...line, gstPct: '17' }).success).toBe(false);
    expect(PurchaseLineSchema.safeParse({ ...line, quantity: '0', gstPct: '18' }).success).toBe(false);
    expect(PurchaseLineSchema.safeParse({ ...line, unitPrice: '1.23456', gstPct: '18' }).success).toBe(false);
  });
});
