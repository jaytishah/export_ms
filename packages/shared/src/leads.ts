import { z } from 'zod';
import { checkEmail, scoreLead } from './growth';

/** Every channel a lead can arrive through (1.1.1, 1.1.2, 1.1.3, 1.4.3). */
export const LEAD_SOURCES = ['website', 'email', 'whatsapp', 'indiamart', 'alibaba', 'tradeindia', 'trade_fair', 'referral', 'ads', 'csv', 'manual'] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  website: 'Website form', email: 'Email', whatsapp: 'WhatsApp', indiamart: 'IndiaMART', alibaba: 'Alibaba', tradeindia: 'TradeIndia',
  trade_fair: 'Trade fair', referral: 'Referral', ads: 'Ads', csv: 'CSV import', manual: 'Added by hand',
};

export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'converted', 'lost'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = { new: 'New', contacted: 'Contacted', qualified: 'Qualified', converted: 'Converted', lost: 'Lost' };

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

/** A lead as captured from any channel. Name plus one way to reach them is the minimum. */
export const LeadInputSchema = z.object({
  source: z.enum(LEAD_SOURCES).default('manual'),
  name: z.string().trim().min(2, 'Enter a name').max(120),
  company: text(160), email: text(200), phone: text(40),
  /** ISO 3166 alpha-2. */
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Use a 2-letter country code').optional().or(z.literal('').transform(() => undefined)),
  productInterest: text(200), message: text(4000), campaign: text(120),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
}).refine((l) => l.email || l.phone, { message: 'Give an email or a phone number', path: ['email'] });
export type LeadInput = z.input<typeof LeadInputSchema>;

/** What a public website form may send: the same fields, the source fixed by the form, plus a spam trap. */
export const PublicLeadSchema = z.object({
  name: z.string().trim().min(2).max(120), company: text(160), email: text(200), phone: text(40),
  country: text(2), productInterest: text(200), message: text(4000), campaign: text(120),
  /** Hidden field: people leave it empty, bots fill it. */
  website: z.string().max(200).optional(),
});

export const LeadUpdateSchema = z.object({
  version: z.number().int().positive(),
  status: z.enum(LEAD_STATUSES).optional(),
  ownerId: z.uuid().optional().or(z.literal('')),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
  note: z.string().trim().min(1).max(2000).optional(),
  lostReason: z.string().trim().max(240).optional(),
});

/** Fit, intent and grade for a newly captured lead, from what it tells us (1.1.6). */
export function scoreIncoming(l: { email?: string; phone?: string; company?: string; message?: string; productInterest?: string; source: LeadSource }) {
  const msg = `${l.message ?? ''} ${l.productInterest ?? ''}`.toLowerCase();
  return scoreLead({
    activeMarket: false,
    productMatch: l.productInterest ? 'related' : 'none',
    buyerType: /\b(import|importer|distribut|wholesal)/.test(msg) ? 'importer' : /\b(project|contract|hotel|tower)/.test(msg) ? 'project' : /\b(retail|showroom|shop)/.test(msg) ? 'retailer' : 'unknown',
    emailVerdict: l.email ? checkEmail(l.email).verdict : 'invalid',
    hasWebsite: !!l.company, hasPhone: !!l.phone,
    quoteRequested: /\b(price|quote|quotation|rate|cif|fob|offer)\b/.test(msg),
    sampleRequested: /\bsample/.test(msg),
    lastReplyDays: l.source === 'email' || l.source === 'whatsapp' ? 0 : undefined,
  });
}

export interface LeadNote { at: string; by: string | null; text: string }
export interface LeadRow {
  id: string; version: number; source: LeadSource; status: LeadStatus; name: string; company: string | null; email: string | null; phone: string | null;
  country: string | null; productInterest: string | null; message: string | null; campaign: string | null; tags: string[];
  fit: number; intent: number; grade: 'A' | 'B' | 'C' | 'D'; ownerName: string | null; notes: LeadNote[]; lostReason: string | null;
  buyerId: string | null; enquiryId: string | null; createdAt: string;
}
export interface LeadList { rows: LeadRow[]; bySource: Record<string, number>; byStatus: Record<string, number>; total: number }

/** An automation rule run on every new lead, in order (8.3.1 for the leads inbox). Every condition set must match. */
export const LeadRuleSchema = z.object({
  name: z.string().trim().min(2, 'Name the rule').max(80),
  active: z.boolean().default(true),
  conditions: z.object({
    sources: z.array(z.enum(LEAD_SOURCES)).max(11).default([]),
    grades: z.array(z.enum(['A', 'B', 'C', 'D'])).max(4).default([]),
    countries: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)).max(50).default([]),
    /** Matched case-insensitively against the message, product interest and company. */
    keyword: z.string().trim().max(60).optional().transform((v) => v || undefined),
  }).default({ sources: [], grades: [], countries: [], keyword: undefined }),
  actions: z.object({
    /** One person, or several to share leads in turn (round robin). */
    assignTo: z.array(z.uuid()).max(20).default([]),
    addTags: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
    setStatus: z.enum(['contacted', 'qualified']).optional(),
    taskTitle: z.string().trim().max(160).optional().transform((v) => v || undefined),
    taskDueDays: z.number().int().min(0).max(60).default(1),
  }).refine((a) => a.assignTo.length || a.addTags.length || a.setStatus || a.taskTitle, 'Choose at least one action'),
});
export type LeadRuleInput = z.input<typeof LeadRuleSchema>;
export type LeadRuleConfig = z.output<typeof LeadRuleSchema>;
export interface LeadRuleView extends LeadRuleConfig { id: string; version: number; runs: number; lastRunAt: string | null }

/** Does a new lead satisfy every condition of a rule? Empty condition lists match anything. */
export function ruleMatches(c: LeadRuleConfig['conditions'], l: { source: LeadSource; grade: string; country?: string | null; message?: string | null; productInterest?: string | null; company?: string | null }) {
  if (c.sources.length && !c.sources.includes(l.source)) return false;
  if (c.grades.length && !c.grades.includes(l.grade as 'A')) return false;
  if (c.countries.length && !(l.country && c.countries.includes(l.country.toUpperCase()))) return false;
  if (c.keyword) {
    const hay = `${l.message ?? ''} ${l.productInterest ?? ''} ${l.company ?? ''}`.toLowerCase();
    if (!hay.includes(c.keyword.toLowerCase())) return false;
  }
  return true;
}

/** Round robin: the run count picks whose turn it is. */
export const nextAssignee = (assignTo: string[], runs: number) => (assignTo.length ? assignTo[runs % assignTo.length]! : null);

/** A call or meeting with a buyer or lead (1.2.6), stored in UTC and shown in both time zones. */
export const AppointmentSchema = z.object({
  title: z.string().trim().min(2, 'Say what the meeting is about').max(160),
  startsAt: z.iso.datetime({ offset: true }),
  minutes: z.number().int().min(10).max(480).default(30),
  /** IANA zone of the other party, e.g. Asia/Dubai, so the invite reads in their local time. */
  timeZone: z.string().trim().min(3).max(60).default('Asia/Kolkata'),
  kind: z.enum(['call', 'video', 'visit', 'trade_fair']).default('video'),
  meetingLink: z.url().optional().or(z.literal('').transform(() => undefined)),
  leadId: z.uuid().optional(), buyerId: z.uuid().optional(),
  withName: z.string().trim().min(2).max(120),
  notes: z.string().trim().max(1000).optional(),
});
export type AppointmentInput = z.input<typeof AppointmentSchema>;
export interface AppointmentView {
  id: string; title: string; startsAt: string; minutes: number; timeZone: string; kind: 'call' | 'video' | 'visit' | 'trade_fair';
  meetingLink: string | null; leadId: string | null; buyerId: string | null; withName: string; notes: string | null; ownerName: string | null;
  status: 'scheduled' | 'done' | 'cancelled'; outcome: string | null;
}

/** Wall-clock time of an instant in a time zone, e.g. "Tue 2 Dec, 14:30". */
export function localTime(iso: string, timeZone: string) {
  return new Date(iso).toLocaleString('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Monthly sales target per person (1.2.6): won order value and new qualified leads. */
export const TargetSchema = z.object({
  userId: z.uuid(), month: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM'),
  currency: z.string().trim().length(3).toUpperCase().default('USD'),
  orderValue: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter an amount'),
  qualifiedLeads: z.number().int().min(0).max(10_000).default(0),
});
export interface TargetProgress {
  id: string; userId: string; name: string; month: string; currency: string;
  orderValue: string; wonValue: string; qualifiedLeads: number; qualifiedDone: number; pct: number;
}
