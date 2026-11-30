import { describe, expect, it } from 'vitest';
import { approvalExceptions, checkExportDocuments, packageRanges, milestoneAmounts, SaveMilestonesSchema, defaultPacking, igstAmounts, priceQuote, type ExportDocumentSnapshot } from './trade';

describe('Stage 2 calculations', () => {
  it('allocates charges by goods value and rounds each selling amount before summing', () => {
    const quantities = [{ lineId: 'a', quantity: '3' }, { lineId: 'b', quantity: '1.125' }];
    const result = priceQuote(quantities, {
      fxRate: '100', fxBufferPct: '10', marginPct: '20', freightInr: '36', insuranceInr: '6',
      lines: [{ lineId: 'b', unitCostInr: '144' }, { lineId: 'a', unitCostInr: '72' }],
    }, 2);
    expect(result).toEqual({
      lines: [{ lineId: 'a', unitPrice: '1.1111', amount: '3.33' }, { lineId: 'b', unitPrice: '2.2222', amount: '2.50' }],
      total: '5.83', costInr: '420.00', totalInr: '583.00',
    });
  });

  it('counts a partially filled carton with full tare and volume', () => {
    const lineId = '0195f2a0-0000-7000-8000-000000000001';
    expect(defaultPacking({ lineId, quantity: '10.500000' }, {
      packageType: 'carton', unitsPerPack: '6', netPerPack: '12', tarePerPack: '0.25',
      lengthCm: '30', widthCm: '20', heightCm: '10',
    })).toEqual({ lineId, packageType: 'carton', packages: 2, netKg: '21.000000', grossKg: '21.500000', cbm: '0.012000' });
  });

  it('computes IGST on the INR value of the invoice, rounded to paise', () => {
    expect(igstAmounts('6776.30', '80', '18')).toEqual({ taxableInr: '542104.00', igstInr: '97578.72' });
    expect(igstAmounts('0.07', '83.333', '12')).toEqual({ taxableInr: '5.83', igstInr: '0.70' });
  });

  it('cross-checks invoice against packing list and reports each mismatch', () => {
    const id = (n: number) => `0195f2a0-0000-7000-8000-00000000000${n}`;
    const snapshot = {
      commercial: {
        currency: { id: id(9), code: 'USD', decimals: 2 }, total: '13.00',
        lines: [
          { lineId: id(1), sku: 'A', hsCode: '69072100', quantity: '2', unitPrice: '3.5', amount: '7.00' },
          { lineId: id(2), sku: 'B', hsCode: '6907', quantity: '1', unitPrice: '5', amount: '6.00' },
        ],
      },
      packing: [
        { lineId: id(1), packageType: 'box', packages: 1, netKg: '10', grossKg: '9', cbm: '1' },
        { lineId: id(3), packageType: 'box', packages: 1, netKg: '1', grossKg: '1', cbm: '1' },
      ],
      tax: { treatment: 'igst', gstin: 'X', ratePct: '18', fxRate: '80', taxableInr: '1040.00', igstInr: '1.00' },
    } as unknown as ExportDocumentSnapshot;
    expect(checkExportDocuments(snapshot)).toEqual([
      'A gross weight is less than its net weight',
      'B is on the invoice but not on the packing list',
      'B needs an 8-digit ITC-HS code',
      'B amount does not equal quantity × unit price',
      'The packing list has a line that is not on the invoice',
      'The IGST amount does not match the invoice value',
    ]);
  });

  it('splits an order total into milestones that sum exactly, and requires shares totalling 100%', () => {
    expect(milestoneAmounts('6776.30', 2, [{ pct: '30' }, { pct: '70' }])).toEqual(['2032.89', '4743.41']);
    expect(milestoneAmounts('100.00', 2, [{ pct: '33.33' }, { pct: '33.33' }, { pct: '33.34' }])).toEqual(['33.33', '33.33', '33.34']);
    expect(milestoneAmounts('10', 0, [{ pct: '33.33' }, { pct: '66.67' }])).toEqual(['3', '7']);
    const plan = (pcts: string[]) => SaveMilestonesSchema.safeParse({ expectedVersion: 1, milestones: pcts.map((pct) => ({ kind: 'tt', pct, trigger: 'order', days: 0 })) }).success;
    expect(plan(['30', '70'])).toBe(true);
    expect(plan(['30', '60'])).toBe(false);
    expect(plan(['100.01'])).toBe(false);
  });

  it('numbers packages consecutively across lines', () => {
    expect(packageRanges([{ lineId: 'a', packages: 1000 }, { lineId: 'b', packages: 200 }, { lineId: 'c', packages: 1 }])).toEqual([
      { lineId: 'a', from: 1, to: 1000 }, { lineId: 'b', from: 1001, to: 1200 }, { lineId: 'c', from: 1201, to: 1201 },
    ]);
  });

  it('flags margin below the floor and INR value above the limit, and nothing without rules', () => {
    const pricing = { marginPct: '8', fxRate: '80' };
    expect(approvalExceptions(pricing, '6776.30', undefined)).toEqual([]);
    expect(approvalExceptions(pricing, '6776.30', { marginFloorPct: '10', valueLimitInr: '500000' })).toEqual([
      'Margin 8% is below the 10% floor',
      'Value INR 542104.00 is above the INR 500000.00 limit',
    ]);
    expect(approvalExceptions({ marginPct: '10', fxRate: '80' }, '6250', { marginFloorPct: '10', valueLimitInr: '500000' })).toEqual([]);
  });
});
