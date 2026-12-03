/** Indian export compliance rules that drive deadline clocks. Values come from effective-dated rules, never constants here. */

/** FEMA realisation period for one invoice, from the rule in force on its shipment date; INR invoices may have their own. */
export const realisationMonths = (rule: { months: number; inr_months?: number }, currency: string | null) =>
  currency === 'INR' && rule.inr_months ? rule.inr_months : rule.months;

/** FEMA (Export of Goods and Services) Regulations 2026, Reg 13: a year past due, further exports need full advance or an irrevocable LC. */
export const advanceOrLcOnly = (milestones: { kind: string }[]) => milestones.every((m) => m.kind === 'advance' || m.kind === 'lc');

/** IEC must be updated every year between 1 April and 30 June; returns the 30 June that is due next. */
export function iecUpdateDue(lastUpdateOn: string | null, today: string): string {
  const y = Number(today.slice(0, 4));
  return lastUpdateOn && lastUpdateOn >= `${y}-04-01` ? `${y + 1}-06-30` : `${y}-06-30`;
}
