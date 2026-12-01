import { describe, expect, it } from 'vitest';
import { RemittanceSchema, addMonths, allocateRemittance, fxGainInr, incentive, realisation } from './finance';

describe('realisation deadline', () => {
  it('adds calendar months and clamps to month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2027-11-30', 15)).toBe('2029-02-28');
    expect(addMonths('2026-12-01', 15)).toBe('2028-03-01');
  });

  it('tracks open, part-realised, overdue and realised', () => {
    expect(realisation('1000', '0', null, '2026-12-01', 15)).toMatchObject({ status: 'not_shipped', dueOn: null });
    expect(realisation('1000', '0', '2026-01-10', '2026-12-01', 15)).toMatchObject({ status: 'open', dueOn: '2027-04-10', outstandingFc: '1000.00' });
    expect(realisation('1000', '400', '2026-01-10', '2026-12-01', 15)).toMatchObject({ status: 'part_realised', outstandingFc: '600.00' });
    expect(realisation('1000', '400', '2025-01-10', '2026-12-01', 15)).toMatchObject({ status: 'overdue', dueOn: '2026-04-10' });
    expect(realisation('1000', '1000', '2025-01-10', '2026-12-01', 15)).toMatchObject({ status: 'realised', outstandingFc: '0.00' });
    expect(realisation('1000', '0', '2026-11-01', '2026-12-01', 15).daysLeft).toBe(427); // 1 Dec 2026 → 1 Feb 2028
  });
});

describe('remittance allocation and FX', () => {
  it('fills the earliest due invoice first and keeps the excess unallocated', () => {
    expect(allocateRemittance('1500', [
      { id: 'late', outstandingFc: '1000', dueOn: '2027-06-01' },
      { id: 'early', outstandingFc: '800', dueOn: '2027-03-01' },
    ])).toEqual({ lines: [{ id: 'early', amountFc: '800.00' }, { id: 'late', amountFc: '700.00' }], unallocatedFc: '0.00' });
    expect(allocateRemittance('100', [{ id: 'a', outstandingFc: '40', dueOn: null }])).toEqual({ lines: [{ id: 'a', amountFc: '40.00' }], unallocatedFc: '60.00' });
  });

  it('computes realised exchange gain or loss', () => {
    expect(fxGainInr('1000', '83.10', '84.25')).toBe('1150.00');
    expect(fxGainInr('1000', '83.10', '82.60')).toBe('-500.00');
  });

  it('refuses allocations above the amount received', () => {
    const base = { receivedOn: '2026-12-01', currency: 'usd', amountFc: '1000', inrRate: '84', reference: 'UTR123' };
    const id = '0190d2f0-0000-7000-8000-000000000001';
    expect(RemittanceSchema.parse({ ...base, allocations: [{ shipmentId: id, amountFc: '980' }], bankChargesFc: '20' }).currency).toBe('USD');
    expect(RemittanceSchema.safeParse({ ...base, allocations: [{ shipmentId: id, amountFc: '990' }], bankChargesFc: '20' }).success).toBe(false);
  });
});

describe('export incentives', () => {
  it('applies the rate to FOB and limits it by the per-unit cap', () => {
    expect(incentive({ scheme: 'rodtep', fobInr: '1000000', quantity: '5000', ratePct: '0.9' })).toEqual({ amountInr: '9000.00', cappedBy: 'rate' });
    expect(incentive({ scheme: 'rodtep', fobInr: '1000000', quantity: '5000', ratePct: '0.9', capPerUnitInr: '1.2' })).toEqual({ amountInr: '6000.00', cappedBy: 'unit_cap' });
    expect(incentive({ scheme: 'drawback', fobInr: '500000', quantity: '100', ratePct: '1.5', capPerUnitInr: '' }).amountInr).toBe('7500.00');
  });
});
