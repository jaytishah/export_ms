import { z } from 'zod';
import { Dec, decimalStr } from './money';

/** Adds whole calendar months to an ISO date, clamping to the month's last day (31 Jan + 1 month → 28/29 Feb). */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export type RealisationStatus = 'not_shipped' | 'open' | 'part_realised' | 'realised' | 'overdue';
export const REALISATION_LABELS: Record<RealisationStatus, string> = {
  not_shipped: 'Not shipped', open: 'Awaiting payment', part_realised: 'Part realised', realised: 'Realised', overdue: 'Overdue',
};

/**
 * Export realisation under FEMA (6.3.6): the full export value must be realised within `periodMonths` of the
 * shipment date. The period is a rule input (verify the current RBI limit), never hard-coded by callers.
 * Amounts are in the invoice currency.
 */
export function realisation(invoiceFc: string, realisedFc: string, shippedOn: string | null, today: string, periodMonths: number) {
  const outstanding = Dec.max(new Dec(invoiceFc).minus(realisedFc), 0);
  const fully = outstanding.isZero() && new Dec(invoiceFc).gt(0);
  if (!shippedOn) return { status: (fully ? 'realised' : 'not_shipped') as RealisationStatus, outstandingFc: outstanding.toFixed(2), dueOn: null, daysLeft: null };
  const dueOn = addMonths(shippedOn, periodMonths);
  const daysLeft = dayDiff(today, dueOn);
  const status: RealisationStatus = fully ? 'realised' : daysLeft < 0 ? 'overdue' : new Dec(realisedFc).gt(0) ? 'part_realised' : 'open';
  return { status, outstandingFc: outstanding.toFixed(2), dueOn, daysLeft };
}

/**
 * Splits a buyer's remittance across open invoices (6.3.5): earliest due first, each up to what it still
 * owes. What cannot be placed is returned as unallocated (an advance or excess to review).
 */
export function allocateRemittance(amountFc: string, open: { id: string; outstandingFc: string; dueOn: string | null }[]) {
  let left = new Dec(amountFc);
  const order = [...open].sort((a, b) => (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999'));
  const lines: { id: string; amountFc: string }[] = [];
  for (const inv of order) {
    if (left.lte(0)) break;
    const take = Dec.min(left, inv.outstandingFc);
    if (take.gt(0)) { lines.push({ id: inv.id, amountFc: take.toFixed(2) }); left = left.minus(take); }
  }
  return { lines, unallocatedFc: left.toFixed(2) };
}

/**
 * Realised exchange gain or loss in INR on an allocation: (rate received − rate booked on the invoice) × amount.
 */
export const fxGainInr = (amountFc: string, bookedRate: string, realisedRate: string) =>
  new Dec(realisedRate).minus(bookedRate).times(amountFc).toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2);

export const IncentiveSchema = z.object({
  scheme: z.enum(['rodtep', 'drawback', 'rosctl']),
  fobInr: decimalStr(2), quantity: decimalStr(6),
  ratePct: decimalStr(4), capPerUnitInr: decimalStr(4).optional().or(z.literal('').transform(() => undefined)),
});

/**
 * RoDTEP, RoSCTL and duty drawback by shipping bill line (6.4.1): rate % of FOB value in INR, limited to the
 * per-unit cap × quantity where the schedule gives one. Rates and caps come from the effective-dated schedule.
 */
export function incentive(input: z.input<typeof IncentiveSchema>) {
  const i = IncentiveSchema.parse(input);
  const byRate = new Dec(i.fobInr).times(i.ratePct).div(100);
  const cap = i.capPerUnitInr ? new Dec(i.capPerUnitInr).times(i.quantity) : null;
  const amount = cap && cap.lt(byRate) ? cap : byRate;
  return { amountInr: amount.toDecimalPlaces(2, Dec.ROUND_HALF_UP).toFixed(2), cappedBy: cap && cap.lt(byRate) ? ('unit_cap' as const) : ('rate' as const) };
}

const fc = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount').refine((v) => /[1-9]/.test(v), 'Enter an amount above zero');

/** A foreign inward remittance from a buyer, with its allocation to shipments (6.3.4, 6.3.5). */
export const RemittanceSchema = z.object({
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date'),
  currency: z.string().trim().length(3).transform((v) => v.toUpperCase()),
  amountFc: fc,
  inrRate: z.string().trim().regex(/^\d{1,6}(\.\d{1,4})?$/, 'Enter the rate the bank applied'),
  bankChargesFc: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount').default('0'),
  reference: z.string().trim().min(3, 'Enter the UTR, SWIFT or bank reference').max(60),
  irmNumber: z.string().trim().max(60).optional(),
  allocations: z.array(z.object({ shipmentId: z.uuid(), amountFc: fc })).max(50).default([]),
}).superRefine((r, issue) => {
  const total = r.allocations.reduce((a, x) => a.plus(x.amountFc), new Dec(0)).plus(r.bankChargesFc);
  if (total.gt(r.amountFc)) issue.addIssue({ code: 'custom', path: ['allocations'], message: 'Allocations and charges exceed the amount received' });
  if (new Set(r.allocations.map((a) => a.shipmentId)).size !== r.allocations.length) issue.addIssue({ code: 'custom', path: ['allocations'], message: 'A shipment is listed twice' });
});
export type RemittanceInput = z.input<typeof RemittanceSchema>;

export interface RealisationRow {
  shipmentId: string; shipmentNumber: string; salesOrderNumber: string; buyerName: string; currency: string;
  invoiceFc: string; realisedFc: string; outstandingFc: string; shippedOn: string | null; dueOn: string | null; daysLeft: number | null;
  status: RealisationStatus;
}

export interface RemittanceRow {
  id: string; receivedOn: string; currency: string; amountFc: string; inrRate: string; amountInr: string; bankChargesFc: string;
  reference: string; irmNumber: string | null; allocatedFc: string; unallocatedFc: string; shipments: string[];
}
