import { describe, expect, it } from 'vitest';
import { advanceOrLcOnly, iecUpdateDue, realisationMonths } from './compliance';

describe('FEMA realisation period', () => {
  it('uses the INR period for INR invoices when the rule has one', () => {
    expect(realisationMonths({ months: 9, inr_months: 12 }, 'INR')).toBe(12);
    expect(realisationMonths({ months: 9, inr_months: 12 }, 'USD')).toBe(9);
    expect(realisationMonths({ months: 15 }, 'INR')).toBe(15);
  });
});

describe('FEMA Reg 13 caution', () => {
  it('allows only full advance or letter of credit', () => {
    expect(advanceOrLcOnly([{ kind: 'advance' }])).toBe(true);
    expect(advanceOrLcOnly([{ kind: 'lc' }])).toBe(true);
    expect(advanceOrLcOnly([{ kind: 'advance' }, { kind: 'lc' }])).toBe(true);
    expect(advanceOrLcOnly([{ kind: 'advance' }, { kind: 'cad' }])).toBe(false);
    expect(advanceOrLcOnly([{ kind: 'da' }])).toBe(false);
  });
});

describe('IEC annual update (1 April to 30 June)', () => {
  it('is due this 30 June until updated inside this year’s window', () => {
    expect(iecUpdateDue(null, '2026-12-03')).toBe('2026-06-30'); // missed
    expect(iecUpdateDue('2025-06-01', '2026-03-15')).toBe('2026-06-30'); // window ahead
    expect(iecUpdateDue('2026-02-01', '2026-03-15')).toBe('2026-06-30'); // before the window does not count
    expect(iecUpdateDue('2025-06-01', '2026-05-01')).toBe('2026-06-30'); // window open
  });
  it('moves to next year once updated in this year’s window', () => {
    expect(iecUpdateDue('2026-05-10', '2026-12-03')).toBe('2027-06-30');
    expect(iecUpdateDue('2026-04-01', '2026-04-10')).toBe('2027-06-30');
  });
});
