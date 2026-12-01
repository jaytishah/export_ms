import { z } from 'zod';
import { Dec } from './money';

/** Physical shipment lifecycle (DECISIONS D-12). Money steps are closeout milestones, not states. */
export const SHIPMENT_STATES = ['planned', 'booked', 'ready', 'stuffed', 'in_transit', 'arrived', 'delivered', 'closed'] as const;
export type ShipmentState = (typeof SHIPMENT_STATES)[number];
export const SHIPMENT_STATE_LABELS: Record<ShipmentState, string> = {
  planned: 'Planned', booked: 'Booked', ready: 'Ready', stuffed: 'Stuffed', in_transit: 'In transit',
  arrived: 'Arrived', delivered: 'Delivered', closed: 'Closed',
};

/** Shipment events in the order they normally happen (5.3.1, 5.3.2), and the state each one moves the shipment to. */
export const MILESTONES = [
  { key: 'ready', label: 'Cargo ready', state: 'ready' },
  { key: 'empty_pickup', label: 'Empty container picked up', state: 'ready' },
  { key: 'stuffed', label: 'Stuffed and sealed', state: 'stuffed' },
  { key: 'gate_in', label: 'Gate-in at port or ICD', state: 'stuffed' },
  { key: 'leo', label: 'Let export order (LEO)', state: 'stuffed' },
  { key: 'departed', label: 'Vessel or flight departed', state: 'in_transit' },
  { key: 'transshipment', label: 'Transshipment', state: 'in_transit' },
  { key: 'arrived', label: 'Arrived at destination', state: 'arrived' },
  { key: 'discharged', label: 'Discharged', state: 'arrived' },
  { key: 'gate_out', label: 'Full container gate-out', state: 'arrived' },
  { key: 'delivered', label: 'Delivered to buyer', state: 'delivered' },
  { key: 'empty_returned', label: 'Empty container returned', state: 'delivered' },
  { key: 'closed', label: 'Shipment closed', state: 'closed' },
] as const satisfies readonly { key: string; label: string; state: ShipmentState }[];
export type MilestoneKey = (typeof MILESTONES)[number]['key'];
export const MILESTONE_KEYS = MILESTONES.map((m) => m.key) as [MilestoneKey, ...MilestoneKey[]];

/** Current state: the furthest state any recorded milestone reaches; a booking alone makes it Booked. */
export function shipmentState(milestones: MilestoneKey[], booked: boolean): ShipmentState {
  let best: ShipmentState = booked ? 'booked' : 'planned';
  for (const key of milestones) {
    const s = MILESTONES.find((m) => m.key === key)?.state;
    if (s && SHIPMENT_STATES.indexOf(s) > SHIPMENT_STATES.indexOf(best)) best = s;
  }
  return best;
}

/** ISO 6346 check digit for the first 10 characters of a container number (owner code, category, serial). */
export function iso6346CheckDigit(first10: string): number {
  const s = first10.toUpperCase();
  if (!/^[A-Z]{3}[UJZR]\d{6}$/.test(s)) throw new Error('Container number is 4 letters (ending U, J, Z or R) and 6 digits');
  // Letter values skip multiples of 11: A=10, B=12 … K=21, L=23 …
  const value = (ch: string) => {
    if (/\d/.test(ch)) return Number(ch);
    let v = 10;
    for (let c = 65; c < ch.charCodeAt(0); c++) { v++; if (v % 11 === 0) v++; }
    return v;
  };
  const sum = [...s].reduce((acc, ch, i) => acc + value(ch) * 2 ** i, 0);
  return (sum % 11) % 10;
}
export const isContainerNumber = (v: string) => {
  const s = v.replace(/[\s-]/g, '').toUpperCase();
  try { return s.length === 11 && iso6346CheckDigit(s.slice(0, 10)) === Number(s[10]); } catch { return false; }
};

export const SHIPMENT_MODES = ['sea_fcl', 'sea_lcl', 'air', 'road', 'courier'] as const;
export type ShipmentMode = (typeof SHIPMENT_MODES)[number];
export const SHIPMENT_MODE_LABELS: Record<ShipmentMode, string> = { sea_fcl: 'Sea FCL', sea_lcl: 'Sea LCL', air: 'Air', road: 'Road', courier: 'Courier' };

const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const optDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date').optional().or(z.literal('').transform(() => undefined));
const optDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'Use a date and time').optional().or(z.literal('').transform(() => undefined));

export const ContainerSchema = z.object({
  number: z.string().trim().transform((v) => v.replace(/[\s-]/g, '').toUpperCase()).refine(isContainerNumber, 'Not a valid container number (check digit)'),
  type: z.enum(['20GP', '40GP', '40HC', '20RF', '40RF', 'other']),
  seal: optText(40),
  tareKg: z.string().trim().regex(/^\d{1,6}(\.\d{1,2})?$/, 'Enter kg').optional().or(z.literal('').transform(() => undefined)),
});
export type ShipmentContainer = z.output<typeof ContainerSchema>;

/** Booking and routing for a shipment (5.2.2, 5.2.3, 5.2.4, 5.2.6). */
export const ShipmentBookingSchema = z.object({
  version: z.number().int().positive(),
  mode: z.enum(SHIPMENT_MODES),
  carrier: optText(120), forwarder: optText(120), bookingNo: optText(60),
  vessel: optText(120), voyage: optText(40),
  portOfLoading: optText(120), portOfDischarge: optText(120), finalDestination: optText(120),
  etd: optDate, eta: optDate,
  docCutoff: optDateTime, vgmCutoff: optDateTime, gateCutoff: optDateTime,
  blNumber: optText(60), blType: z.enum(['original', 'telex', 'seaway', 'ebl', 'awb']).optional(),
  freeDaysDemurrage: z.number().int().min(0).max(90).default(0),
  freeDaysDetention: z.number().int().min(0).max(90).default(0),
  /** Daily rate per container in INR, from the line's tariff. */
  demurrageRateInr: z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount').default('0'),
  detentionRateInr: z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Enter an amount').default('0'),
  containers: z.array(ContainerSchema).max(50).default([]),
}).superRefine((b, issue) => {
  if (b.etd && b.eta && b.eta < b.etd) issue.addIssue({ code: 'custom', path: ['eta'], message: 'Arrival cannot be before departure' });
  const seen = new Set<string>();
  b.containers.forEach((c, i) => {
    if (seen.has(c.number)) issue.addIssue({ code: 'custom', path: ['containers', i, 'number'], message: 'Container listed twice' });
    seen.add(c.number);
  });
});
export type ShipmentBookingInput = z.input<typeof ShipmentBookingSchema>;
export type ShipmentBooking = Omit<z.output<typeof ShipmentBookingSchema>, 'version'>;

export const ShipmentMilestoneSchema = z.object({
  kind: z.enum(MILESTONE_KEYS),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date'),
  note: z.string().trim().max(240).optional(),
});

export interface ShipmentListRow {
  id: string; number: string; salesOrderNumber: string; buyerName: string; state: ShipmentState; mode: ShipmentMode | null;
  portOfDischarge: string | null; etd: string | null; eta: string | null; containers: number;
}
export interface ShipmentView extends ShipmentListRow {
  version: number; enquiryId: string; booking: ShipmentBooking | null;
  milestones: { id: string; kind: MilestoneKey; occurredOn: string; note: string | null; createdBy: string | null }[];
  charges: PortCharges | null;
}

export interface PortCharges { demurrageDays: number; detentionDays: number; demurrageInr: string; detentionInr: string; running: boolean }

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Demurrage and detention (5.3.5), merchant haulage style, all dates inclusive day counts:
 * demurrage runs from discharge to full gate-out, detention from gate-out to empty return, each after its free
 * days. An open period counts to `today` and is reported as still running. Charges = chargeable days × containers × daily rate.
 */
export function portCharges(m: { discharged?: string; gateOut?: string; emptyReturned?: string }, today: string,
  free: { demurrage: number; detention: number }, rateInr: { demurrage: string; detention: string }, containers: number): PortCharges | null {
  if (!m.discharged) return null;
  const n = Math.max(containers, 1);
  const demEnd = m.gateOut ?? today;
  const demurrageDays = Math.max(0, days(m.discharged, demEnd) + 1 - free.demurrage);
  const detentionDays = m.gateOut ? Math.max(0, days(m.gateOut, m.emptyReturned ?? today) + 1 - free.detention) : 0;
  return {
    demurrageDays, detentionDays,
    demurrageInr: new Dec(rateInr.demurrage).times(demurrageDays * n).toFixed(2), detentionInr: new Dec(rateInr.detention).times(detentionDays * n).toFixed(2),
    running: !m.gateOut || !m.emptyReturned,
  };
}
