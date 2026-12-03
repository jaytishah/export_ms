import { afterAll, describe, expect, it } from 'vitest';
import { closeDb } from '../src/db/client';
import { runAsSystem as runAs } from '../src/core/context';

const runAsSystem = <T>(fn: () => Promise<T>) => runAs(fn, { permissions: new Set(['*']) });
import { MastersService } from '../src/modules/masters';
import { getApp } from './helpers';

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

describe('versioned HS master (9.1.2)', () => {
  it('keeps one row per code per nomenclature edition', async () => {
    const masters = new MastersService();
    const base = { code: '69072300', description: 'Ceramic tiles; water absorption > 10% (test)', edition: 'HS2022', valid_from: '2022-01-01' };
    const a = await runAsSystem(() => masters.create('hs_code', base));
    const [row] = await runAsSystem(async () => (await masters.list('hs_code', { q: '69072300' })).rows);
    expect(row).toMatchObject({ id: a.id, edition: 'HS2022', valid_from: '2022-01-01' });
    await expect(runAsSystem(() => masters.create('hs_code', base))).rejects.toThrow();
    const next = await runAsSystem(() => masters.create('hs_code', { ...base, edition: 'HS2028', valid_from: '2028-01-01', source_ref: 'WCO HS 2028 (test)' }));
    expect(next.id).not.toBe(a.id);
  });
});
