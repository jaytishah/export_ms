import { Dec } from './money';

export interface MatchLine {
  label: string;
  orderedQty: string; poRate: string;
  /** Accepted quantity from goods receipts. */
  receivedQty: string;
  invoicedQty: string; invoiceRate: string;
}
export type MatchIssue = 'not_received' | 'billed_above_received' | 'billed_above_ordered' | 'rate_above_po' | 'rate_below_po';

/**
 * Three-way match (2.2.5): a supplier invoice line is payable when its quantity is within what was received
 * (and ordered) and its rate is within the rate tolerance of the PO. Tolerances are percentages; the amount
 * at risk is what the invoice charges beyond received quantity × PO rate.
 */
export function threeWayMatch(lines: MatchLine[], tolerance = { qtyPct: '0', ratePct: '0' }) {
  const out = lines.map((l) => {
    const issues: MatchIssue[] = [];
    const billed = new Dec(l.invoicedQty);
    const received = new Dec(l.receivedQty);
    const qtyCap = (base: string) => new Dec(base).times(new Dec(100).plus(tolerance.qtyPct)).div(100);
    if (received.isZero() && billed.gt(0)) issues.push('not_received');
    else if (billed.gt(qtyCap(l.receivedQty))) issues.push('billed_above_received');
    if (billed.gt(qtyCap(l.orderedQty))) issues.push('billed_above_ordered');
    const rateGap = new Dec(l.invoiceRate).minus(l.poRate);
    const rateTol = new Dec(l.poRate).times(tolerance.ratePct).div(100);
    if (rateGap.gt(rateTol)) issues.push('rate_above_po');
    else if (rateGap.neg().gt(rateTol)) issues.push('rate_below_po');
    const invoiced = billed.times(l.invoiceRate);
    const payable = Dec.min(billed, received).times(Dec.min(l.invoiceRate, l.poRate));
    return {
      label: l.label, issues,
      invoiced: invoiced.toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2),
      atRisk: Dec.max(invoiced.minus(payable), 0).toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2),
    };
  });
  const atRisk = out.reduce((a, l) => a.plus(l.atRisk), new Dec(0)).toFixed(2);
  // A lower rate than the PO is reported but does not block payment.
  const blocking = out.some((l) => l.issues.some((i) => i !== 'rate_below_po'));
  return { lines: out, atRisk, status: blocking ? ('review' as const) : ('match' as const) };
}

/** Normalises a supplier invoice number for duplicate checks: case, spaces, slashes, dashes and leading zeros. */
export const invoiceKey = (supplierId: string, number: string) =>
  `${supplierId}:${number.toUpperCase().replace(/[\s/\-_.]/g, '').replace(/^0+(?=\d)/, '')}`;

export interface SupplierQuote { supplier: string; unitPrice: string; leadDays: number; quality: number; creditDays: number }
export interface QuoteWeights { price: number; lead: number; quality: number; credit: number }

/**
 * Multi-vendor comparison (2.2.2): each criterion scored 0–100 against the best quote (cheapest price,
 * shortest lead time, highest quality rating 0–100, longest credit), then weighted. Ties keep input order.
 */
export function compareQuotes(quotes: SupplierQuote[], weights: QuoteWeights = { price: 50, lead: 20, quality: 20, credit: 10 }) {
  if (!quotes.length) return [];
  const minPrice = Dec.min(...quotes.map((q) => new Dec(q.unitPrice)));
  const minLead = Math.min(...quotes.map((q) => q.leadDays));
  const maxCredit = Math.max(...quotes.map((q) => q.creditDays));
  const total = weights.price + weights.lead + weights.quality + weights.credit || 1;
  const scored = quotes.map((q, i) => {
    const price = new Dec(q.unitPrice).isZero() ? 100 : minPrice.div(q.unitPrice).times(100).toNumber();
    const lead = q.leadDays <= 0 ? 100 : Math.min(100, (Math.max(minLead, 1) / q.leadDays) * 100);
    const quality = Math.min(Math.max(q.quality, 0), 100);
    const credit = maxCredit <= 0 ? 100 : (q.creditDays / maxCredit) * 100;
    const score = (price * weights.price + lead * weights.lead + quality * weights.quality + credit * weights.credit) / total;
    return { ...q, index: i, scores: { price: Math.round(price), lead: Math.round(lead), quality: Math.round(quality), credit: Math.round(credit) }, score: Math.round(score * 10) / 10 };
  });
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map(({ index: _i, ...q }, rank) => ({ ...q, rank: rank + 1 }));
}
