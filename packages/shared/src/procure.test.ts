import { describe, expect, it } from 'vitest';
import { compareQuotes, invoiceKey, threeWayMatch } from './procure';

describe('three-way match', () => {
  const line = { label: 'Glaze', orderedQty: '100', poRate: '50', receivedQty: '100', invoicedQty: '100', invoiceRate: '50' };

  it('matches an invoice that agrees with the PO and the receipt', () => {
    expect(threeWayMatch([line])).toEqual({ lines: [{ label: 'Glaze', issues: [], invoiced: '5000.00', atRisk: '0.00' }], atRisk: '0.00', status: 'match' });
  });

  it('flags billing above received quantity and a higher rate, with the amount at risk', () => {
    const r = threeWayMatch([{ ...line, receivedQty: '80', invoiceRate: '52' }]);
    expect(r.status).toBe('review');
    expect(r.lines[0]!.issues).toEqual(['billed_above_received', 'rate_above_po']);
    expect(r.lines[0]!.atRisk).toBe('1200.00'); // 100 × 52 billed − 80 × 50 payable
  });

  it('applies tolerances, and reports a lower rate without blocking', () => {
    expect(threeWayMatch([{ ...line, invoicedQty: '102', receivedQty: '100', invoiceRate: '50.5' }], { qtyPct: '2', ratePct: '1' }).status).toBe('match');
    const cheaper = threeWayMatch([{ ...line, invoiceRate: '45' }]);
    expect(cheaper).toMatchObject({ status: 'match', lines: [{ issues: ['rate_below_po'] }] });
  });

  it('blocks an invoice for goods not received', () => {
    expect(threeWayMatch([{ ...line, receivedQty: '0' }]).lines[0]!.issues).toEqual(['not_received']);
  });
});

describe('duplicate invoices and quote comparison', () => {
  it('treats formatting differences in an invoice number as the same invoice', () => {
    expect(invoiceKey('s1', 'inv/2026-27/0042')).toBe(invoiceKey('s1', 'INV 202627 0042'));
    expect(invoiceKey('s1', '0042')).toBe(invoiceKey('s1', '42'));
    expect(invoiceKey('s1', '42')).not.toBe(invoiceKey('s2', '42'));
  });

  it('ranks suppliers on weighted price, lead time, quality and credit', () => {
    const ranked = compareQuotes([
      { supplier: 'Cheap but slow', unitPrice: '90', leadDays: 30, quality: 70, creditDays: 0 },
      { supplier: 'Balanced', unitPrice: '100', leadDays: 10, quality: 90, creditDays: 30 },
    ]);
    expect(ranked.map((q) => [q.rank, q.supplier])).toEqual([[1, 'Balanced'], [2, 'Cheap but slow']]);
    expect(ranked[1]!.scores).toEqual({ price: 100, lead: 33, quality: 70, credit: 0 });
    expect(compareQuotes([
      { supplier: 'A', unitPrice: '90', leadDays: 30, quality: 70, creditDays: 0 },
      { supplier: 'B', unitPrice: '100', leadDays: 10, quality: 90, creditDays: 30 },
    ], { price: 100, lead: 0, quality: 0, credit: 0 })[0]!.supplier).toBe('A');
  });
});
