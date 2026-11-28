import { describe, expect, it } from 'vitest';
import { formatAmount, round, MASTERS, MASTER_KINDS, recordSchema, childRelations, masterSpec, type MasterSpec } from './index';

describe('money', () => {
  it('rounds half-up at scale', () => {
    expect(round('9265.932', 2).toFixed(2)).toBe('9265.93');
    expect(round('0.125', 2).toFixed(2)).toBe('0.13');
    expect(round('-0.125', 2).toFixed(2)).toBe('-0.13');
  });
  it('formats Indian and international grouping without floats', () => {
    expect(formatAmount('772161')).toBe('7,72,161.00');
    expect(formatAmount('12345678.905')).toBe('1,23,45,678.91');
    expect(formatAmount('772161', { style: 'intl' })).toBe('772,161.00');
    expect(formatAmount('-999.5', { scale: 0 })).toBe('-1,000');
    expect(formatAmount('0.1', { scale: 4 })).toBe('0.1000');
    expect(formatAmount('')).toBe('');
  });
});

describe('master registry', () => {
  it('every ref points to a known master and every unique/title field exists', () => {
    for (const k of MASTER_KINDS) {
      const s = MASTERS[k] as MasterSpec;
      const keys = new Set(s.fields.map((f) => f.key));
      expect(keys.has(s.title), `${k}.title`).toBe(true);
      for (const u of s.unique ?? []) for (const c of u) expect(keys.has(c), `${k}.unique.${c}`).toBe(true);
      for (const f of s.fields) if (f.type === 'ref') expect(masterSpec(f.ref!), `${k}.${f.key}`).toBeDefined();
    }
  });

  it('validates and normalises a buyer', () => {
    const schema = recordSchema(MASTERS.buyer, 'create');
    const ok = schema.safeParse({ legal_name: ' Gulf Demo LLC ', country_id: '0195f2a0-0000-7000-8000-000000000001', credit_limit: '50000.00', website: '' });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.legal_name).toBe('Gulf Demo LLC');
      expect(ok.data.website).toBeNull();
      expect(ok.data.tags).toEqual([]);
    }
  });

  it('rejects money as a JS number and missing required fields', () => {
    const r = recordSchema(MASTERS.buyer, 'create').safeParse({ legal_name: '', credit_limit: 50000 });
    expect(r.success).toBe(false);
    const paths = r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
    expect(paths).toEqual(expect.arrayContaining(['legal_name', 'country_id', 'credit_limit']));
  });

  it('upper-cases and checks PAN / GSTIN patterns', () => {
    const s = recordSchema(MASTERS.gst_registration, 'create');
    const ok = s.safeParse({ legal_entity_id: '0195f2a0-0000-7000-8000-000000000001', gstin: '24abcde1234f1z5', state_code: '24' });
    expect(ok.success && ok.data.gstin).toBe('24ABCDE1234F1Z5');
    expect(s.safeParse({ legal_entity_id: '0195f2a0-0000-7000-8000-000000000001', gstin: '24ABCDE1234F', state_code: '24' }).success).toBe(false);
  });

  it('update schema is partial but needs a version', () => {
    const s = recordSchema(MASTERS.buyer, 'update');
    expect(s.safeParse({ city: 'Dubai' }).success).toBe(false);
    expect(s.safeParse({ city: 'Dubai', version: 3 }).success).toBe(true);
  });

  it('finds child relations for the Related tab', () => {
    expect(childRelations('buyer').map((c) => c.kind)).toEqual(expect.arrayContaining(['buyer_address', 'contact']));
  });
});
