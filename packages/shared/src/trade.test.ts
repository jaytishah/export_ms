import { describe, expect, it } from 'vitest';
import { defaultPacking, priceQuote } from './trade';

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
});
