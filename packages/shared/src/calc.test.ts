import { describe, expect, it } from 'vitest';
import { allocate, fifoIssue, gs1CheckDigit, gstSplit, importDuty, landedCost, loadability, sscc, vgm, weightedAverage } from './calc';

describe('allocation and landed cost', () => {
  it('splits so the parts always sum to the whole', () => {
    expect(allocate('100', ['1', '1', '1'])).toEqual(['33.34', '33.33', '33.33']);
    expect(allocate('10', ['0', '0'])).toEqual(['5.00', '5.00']);
    expect(allocate('0.05', ['2', '1', '1'])).toEqual(['0.03', '0.01', '0.01']);
  });

  it('allocates charges by quantity, value or weight and costs each unit', () => {
    const lines = [
      { label: 'A', quantity: '100', value: '1000', weightKg: '900' },
      { label: 'B', quantity: '300', value: '1000', weightKg: '100' },
    ];
    const charges = [{ label: 'Freight', amount: '400' }];
    expect(landedCost({ basis: 'quantity', charges, lines }).lines.map((l) => l.charges)).toEqual(['100.00', '300.00']);
    expect(landedCost({ basis: 'value', charges, lines }).lines.map((l) => l.charges)).toEqual(['200.00', '200.00']);
    const byWeight = landedCost({ basis: 'weight', charges, lines });
    expect(byWeight.lines[0]).toEqual({ label: 'A', value: '1000.00', charges: '360.00', landed: '1360.00', unitCost: '13.6000' });
    expect(byWeight).toMatchObject({ value: '2000.00', charges: '400.00', landed: '2400.00' });
  });
});

describe('import duty and GST', () => {
  it('computes BCD, SWS on BCD, and IGST on the duty-inclusive value', () => {
    expect(importDuty({ assessableValue: '100000', bcdPct: '10', igstPct: '18' })).toEqual({
      bcd: '10000.00', sws: '1000.00', igstBase: '111000.00', igst: '19980.00', cess: '0.00',
      totalDuty: '30980.00', inputCredit: '19980.00', cost: '111000.00',
    });
  });

  it('splits intra-state tax into CGST and SGST that sum exactly, and charges IGST across states or to a SEZ', () => {
    expect(gstSplit('1000.10', '5', 'GJ', 'gj')).toEqual({ kind: 'intra', cgst: '25.01', sgst: '25.00', igst: '0.00', tax: '50.01' });
    expect(gstSplit('1000', '18', 'GJ', 'MH')).toMatchObject({ kind: 'inter', igst: '180.00', cgst: '0.00' });
    expect(gstSplit('1000', '18', 'GJ', 'GJ', true).kind).toBe('inter');
  });
});

describe('GS1 labels', () => {
  it('computes the mod-10 check digit used by GTIN and SSCC', () => {
    expect(gs1CheckDigit('400638133393')).toBe(1); // GTIN-13 4006381333931
    expect(gs1CheckDigit('629104150021')).toBe(3); // GTIN-13 6291041500213
    expect(gs1CheckDigit('10614141234567890')).toBe(8); // GS1 SSCC example 106141412345678908
  });

  it('builds an 18-digit SSCC and rejects serials that do not fit', () => {
    expect(sscc(1, '0614141', 234567890)).toBe('106141412345678908'); // GS1's published SSCC example
    const code = sscc(0, '8901234', 42);
    expect(code).toHaveLength(18);
    expect(Number(code.at(-1))).toBe(gs1CheckDigit(code.slice(0, 17)));
    expect(() => sscc(0, '8901234', 1_000_000_000)).toThrow();
  });
});

describe('container and valuation', () => {
  it('adds cargo, dunnage and tare for VGM and flags an overweight box', () => {
    expect(vgm(['10000', '8000.5'], '150', '3750', '30480')).toEqual({ vgmKg: '21900.50', headroomKg: '8579.50', overweight: false });
    expect(vgm(['28000'], '0', '3750', '30480').overweight).toBe(true);
  });

  it('issues FIFO from the oldest layer and averages receipts', () => {
    expect(fifoIssue([{ quantity: '10', unitCost: '5' }, { quantity: '10', unitCost: '6' }], '15'))
      .toEqual({ cost: '80.00', layers: [{ quantity: '5', unitCost: '6' }] });
    expect(() => fifoIssue([{ quantity: '1', unitCost: '5' }], '2')).toThrow();
    expect(weightedAverage('10', '5', '10', '7')).toBe('6.0000');
  });
});

describe('container loadability', () => {
  it('finds the best orientation and stops at the payload', () => {
    const tiles = loadability({ lengthCm: 60, widthCm: 60, heightCm: 10, grossKg: 30 }, '20GP');
    // space alone: 9 × 3 × 23 = 621 boxes flat; payload 28 200 kg ÷ 30 = 940, so space limits
    expect(tiles).toMatchObject({ count: 621, limitedBy: 'space' });
    const heavy = loadability({ lengthCm: 60, widthCm: 60, heightCm: 10, grossKg: 60 }, '20GP');
    expect(heavy).toMatchObject({ count: 470, limitedBy: 'weight', weightUsedPct: 100 });
  });

  it('keeps upright-only cartons upright', () => {
    const tall = { lengthCm: 40, widthCm: 30, heightCm: 100, grossKg: 1 };
    expect(loadability(tall, '20GP', true).layers).toBe(2);
    expect(loadability(tall, '20GP').count).toBeGreaterThanOrEqual(loadability(tall, '20GP', true).count);
    expect(() => loadability({ ...tall, heightCm: 0 }, '20GP')).toThrow();
  });
});
