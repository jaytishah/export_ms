import { incentive } from './finance';
import { Dec } from './money';

/** One scheme's rate for an HS code, as resolved from the effective-dated rule store. */
export interface IncentiveRate {
  ratePct: string;
  capPerUnitInr: string | null;
  validTo: string | null;
  source: string;
  isSample: boolean;
}
export type IncentiveRates = (hsCode: string) => { rodtep: IncentiveRate | null; drawback: IncentiveRate | null };

/** Incoterms where the seller pays main carriage: the quoted freight and insurance are not part of FOB value. */
const CARRIAGE_PAID = new Set(['CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP']);

/**
 * RoDTEP and duty drawback a quote would earn (6.4.1): rate % of each line's FOB value in INR, capped per unit where
 * the schedule gives a cap. A scheme whose rate lapses before the quote's validity end is flagged, since shipments
 * after that date earn nothing unless it is extended.
 */
export function estimateIncentives(q: {
  incoterm: string; fxRate: string; freightInr: string; insuranceInr: string; validUntil: string;
  lines: { lineId: string; sku: string; hsCode: string; quantity: string; amount: string }[];
  /** Unit cost in INR per line, for splitting freight and insurance by cost share as pricing does. */
  costs: Record<string, string>;
}, rates: IncentiveRates) {
  const cost = (l: { lineId: string; quantity: string }) => new Dec(q.costs[l.lineId] ?? '0').times(l.quantity);
  const goods = Dec.sum(...q.lines.map(cost));
  const charges = CARRIAGE_PAID.has(q.incoterm) ? new Dec(q.freightInr).plus(q.insuranceInr) : new Dec(0);
  const lines = q.lines.map((l) => {
    const share = goods.isZero() ? new Dec(0) : charges.times(cost(l).div(goods));
    const fobInr = new Dec(l.amount).times(q.fxRate).minus(share).toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2);
    const r = rates(l.hsCode);
    const earn = (scheme: 'rodtep' | 'drawback', rate: IncentiveRate | null) => rate && {
      ...rate, ...incentive({ scheme, fobInr, quantity: l.quantity, ratePct: rate.ratePct, capPerUnitInr: rate.capPerUnitInr ?? undefined }),
      endsBeforeValidity: !!rate.validTo && rate.validTo < q.validUntil,
    };
    return { lineId: l.lineId, sku: l.sku, hsCode: l.hsCode, fobInr, rodtep: earn('rodtep', r.rodtep), drawback: earn('drawback', r.drawback) };
  });
  const total = (k: 'rodtep' | 'drawback') => Dec.sum(...lines.map((l) => l[k]?.amountInr ?? '0')).toFixed(2);
  return { lines, totals: { rodtepInr: total('rodtep'), drawbackInr: total('drawback') } };
}
export type IncentiveEstimate = ReturnType<typeof estimateIncentives>;
