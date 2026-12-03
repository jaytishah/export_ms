import { describe, expect, it } from 'vitest';
import { estimateIncentives, type IncentiveRate } from './incentives';

const line = (lineId: string, quantity: string, amount: string, hsCode = '69072100') => ({ lineId, hsCode, quantity, amount, unit: 'BOX', sku: lineId });
const rodtep: IncentiveRate = { ratePct: '1.00', capPerUnitInr: null, validTo: '2026-12-31', source: 'DGFT Notification 41/2026-27', isSample: true };
const drawback: IncentiveRate = { ratePct: '1.20', capPerUnitInr: null, validTo: null, source: 'CBIC 77/2023-Customs (N.T.)', isSample: true };
const rates = () => ({ rodtep, drawback });

describe('export incentive estimate on a quote', () => {
  it('applies the rates to the FOB value in INR', () => {
    const r = estimateIncentives({ incoterm: 'FOB', fxRate: '80', freightInr: '0', insuranceInr: '0', validUntil: '2026-12-20',
      lines: [line('a', '1000', '1000.00')], costs: { a: '60' } }, rates);
    expect(r.lines[0]).toMatchObject({ fobInr: '80000.00', rodtep: { amountInr: '800.00' }, drawback: { amountInr: '960.00' } });
    expect(r.totals).toEqual({ rodtepInr: '800.00', drawbackInr: '960.00' });
  });

  it('takes freight and insurance out of a CIF price, split by cost share', () => {
    const r = estimateIncentives({ incoterm: 'CIF', fxRate: '80', freightInr: '8000', insuranceInr: '2000', validUntil: '2026-12-20',
      lines: [line('a', '100', '600.00'), line('b', '100', '400.00')], costs: { a: '300', b: '100' } }, rates);
    // charges 10000 split 75/25 by cost (30000 vs 10000)
    expect(r.lines.map((l) => l.fobInr)).toEqual(['40500.00', '29500.00']);
  });

  it('caps by the per-unit limit and leaves lines without a rate empty', () => {
    const r = estimateIncentives({ incoterm: 'FOB', fxRate: '80', freightInr: '0', insuranceInr: '0', validUntil: '2026-12-20',
      lines: [line('a', '1000', '1000.00'), line('b', '10', '10.00', '99999999')], costs: { a: '60', b: '1' } },
      (hs) => (hs === '69072100' ? { rodtep: { ...rodtep, capPerUnitInr: '0.50' }, drawback: null } : { rodtep: null, drawback: null }));
    expect(r.lines[0]!.rodtep).toMatchObject({ amountInr: '500.00', cappedBy: 'unit_cap' });
    expect(r.lines[1]).toMatchObject({ rodtep: null, drawback: null });
  });

  it('flags a scheme that ends before the quote is valid until', () => {
    const r = estimateIncentives({ incoterm: 'FOB', fxRate: '80', freightInr: '0', insuranceInr: '0', validUntil: '2027-01-15',
      lines: [line('a', '1000', '1000.00')], costs: { a: '60' } }, rates);
    expect(r.lines[0]!.rodtep).toMatchObject({ endsBeforeValidity: true });
    expect(r.lines[0]!.drawback).toMatchObject({ endsBeforeValidity: false });
  });
});
