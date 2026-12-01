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
