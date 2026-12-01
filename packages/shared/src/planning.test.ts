import { describe, expect, it } from 'vitest';
import { countVariance, runMrp } from './planning';
import { allocatable, inspectionVerdict, jobWorkDueOn, jobWorkReconciliation, samplingPlan, trace, type SamplingTable } from './quality';
import type { BomShape } from './production';

describe('MRP', () => {
  const boms: Record<string, BomShape> = {
    tile: { outputQty: '1', lines: [{ componentId: 'body', quantity: '1' }, { componentId: 'glaze', quantity: '0.1' }] },
    body: { outputQty: '1', lines: [{ componentId: 'clay', quantity: '3' }] },
    kit: { outputQty: '1', lines: [{ componentId: 'tile', quantity: '4' }, { componentId: 'clay', quantity: '1' }] },
  };
  const base = { bomOf: (id: string) => boms[id], today: '2027-01-01' };

  it('nets each level after all its parents and plans make or buy with start-by dates', () => {
    const out = runMrp({
      ...base,
      demands: [{ productId: 'tile', quantity: '100', dueOn: '2027-02-01', ref: 'SO-1' }, { productId: 'kit', quantity: '10', dueOn: '2027-01-20', ref: 'SO-2' }],
      onHand: { tile: '20', clay: '50' }, onOrder: { glaze: '5' },
      leadTimeDays: { kit: 2, tile: 5, body: 3, clay: 10, glaze: 7 },
      moq: { glaze: '25' },
    });
    const by = Object.fromEntries(out.map((o) => [o.productId, o]));
    expect(by.kit).toMatchObject({ action: 'make', quantity: '10', startBy: '2027-01-18', level: 0 });
    // tile: 100 + 40 (kit) − 20 on hand = 120, due by the earlier of 2027-02-01 and the kit start 2027-01-18.
    expect(by.tile).toMatchObject({ action: 'make', quantity: '120', dueOn: '2027-01-18', startBy: '2027-01-13', refs: expect.arrayContaining(['SO-1', 'SO-2']) });
    expect(by.body).toMatchObject({ action: 'make', quantity: '120', startBy: '2027-01-10' });
    // clay: 360 (body) + 10 (kit) − 50 = 320, needed by 2027-01-10 with 10 days lead → late.
    expect(by.clay).toMatchObject({ action: 'buy', quantity: '320', startBy: '2026-12-31', late: true, level: 3 });
    // glaze: 12 − 5 on order = 7, rounded up to the 25 MOQ.
    expect(by.glaze).toMatchObject({ action: 'buy', quantity: '25', netRequirement: '7' });
  });

  it('plans nothing when stock and open supply cover demand', () => {
    expect(runMrp({ ...base, demands: [{ productId: 'clay', quantity: '10', dueOn: '2027-01-05' }], onHand: { clay: '4' }, onOrder: { clay: '6' }, leadTimeDays: {} })).toEqual([]);
  });

  it('flags count variances beyond tolerance, and any variance on zero book', () => {
    expect(countVariance([
      { key: 'a', book: '1000', counted: '997' }, { key: 'b', book: '1000', counted: '990' }, { key: 'c', book: '0', counted: '2' }, { key: 'd', book: '5', counted: '5' },
    ])).toEqual([
      { key: 'a', variance: '-3', variancePct: '-0.30', needsApproval: false },
      { key: 'b', variance: '-10', variancePct: '-1.00', needsApproval: true },
      { key: 'c', variance: '2', variancePct: null, needsApproval: true },
      { key: 'd', variance: '0', variancePct: '0.00', needsApproval: false },
    ]);
  });
});

describe('quality', () => {
  // Synthetic table for testing the engine only: not a standard's values.
  const table: SamplingTable = {
    name: 'test', letters: [{ maxLot: 15, letter: 'A' }, { maxLot: 50, letter: 'B' }, { maxLot: 500, letter: 'C' }, { maxLot: Infinity, letter: 'D' }],
    sampleSize: { A: 3, B: 8, C: 50, D: 125 },
    accept: { '2.5': { A: 'down', B: 0, C: 3, D: 7 }, '0.65': { A: 'down', B: 'down', C: 'down', D: 2 }, '10': { A: 'up', B: 'up', C: 'up', D: 'up' } },
  };

  it('picks the plan for the lot size and follows arrows', () => {
    expect(samplingPlan(table, 400, '2.5')).toEqual({ codeLetter: 'C', planLetter: 'C', sampleSize: 50, accept: 3, reject: 4, fullInspection: false });
    expect(samplingPlan(table, 10, '2.5')).toMatchObject({ codeLetter: 'A', planLetter: 'B', sampleSize: 8, accept: 0 });
    // Arrow leads to a plan bigger than the lot: inspect all of it.
    expect(samplingPlan(table, 40, '0.65')).toMatchObject({ planLetter: 'D', sampleSize: 40, fullInspection: true, accept: 2 });
    expect(() => samplingPlan(table, 40, '10')).toThrow(/No sampling plan/);
    expect(() => samplingPlan(table, 40, '1.0')).toThrow(/not in the test table/);
  });

  it('accepts at Ac, rejects at Re, and never accepts a critical defect', () => {
    expect(inspectionVerdict({ accept: 3, reject: 4 }, { major: 3 }).result).toBe('pass');
    expect(inspectionVerdict({ accept: 3, reject: 4 }, { major: 4 }).result).toBe('fail');
    expect(inspectionVerdict({ accept: 3, reject: 4 }, { major: 0, critical: 1 })).toMatchObject({ result: 'fail', reasons: [expect.stringMatching(/critical/)] });
    expect(inspectionVerdict({ accept: 3, reject: 4 }, { major: 1, minor: 11 }, { accept: 10, reject: 11 }).result).toBe('fail');
  });

  it('keeps held stock out of allocation; a batchless hold covers every batch', () => {
    expect(allocatable('100', '10', [{ batch: 'L1', quantity: '30' }], 'L1')).toBe('60');
    expect(allocatable('100', '10', [{ batch: 'L1', quantity: '30' }], 'L2')).toBe('90');
    expect(allocatable('100', '0', [{ batch: null, quantity: '100' }], 'L2')).toBe('0');
  });

  it('traces a supplier lot forward to shipments and a shipped lot back to suppliers', () => {
    const edges = [
      { from: 'party:sup', to: 'clay:L1', kind: 'receipt' as const, ref: 'GRN-1' },
      { from: 'clay:L1', to: 'tile:WO1', kind: 'consumed' as const, ref: 'WO-1' },
      { from: 'clay:L1', to: 'tile:WO2', kind: 'consumed' as const, ref: 'WO-2' },
      { from: 'tile:WO1', to: 'order:SO-9', kind: 'shipped' as const, ref: 'SHP-1' },
      { from: 'glaze:G7', to: 'tile:WO1', kind: 'consumed' as const, ref: 'WO-1' },
    ];
    expect(trace(edges, 'clay:L1', 'forward').nodes).toEqual(['tile:WO1', 'tile:WO2', 'order:SO-9']);
    expect(trace(edges, 'order:SO-9', 'backward').nodes).toEqual(expect.arrayContaining(['tile:WO1', 'clay:L1', 'glaze:G7', 'party:sup']));
  });

  it('runs job-work return clocks and reconciles material', () => {
    expect(jobWorkDueOn('2026-04-15', 'input')).toBe('2027-04-15');
    expect(jobWorkDueOn('2024-02-29', 'capital_goods')).toBe('2027-03-01');
    expect(jobWorkReconciliation({ sent: '1000', processedReturned: '900', yieldPct: '95', unprocessedReturned: '20', wastage: '30', allowedWastagePct: '2' }))
      .toEqual({ inputConsumed: '947.368421', withJobWorker: '2.631579', excessWastage: '10', overReturned: false });
  });
});
