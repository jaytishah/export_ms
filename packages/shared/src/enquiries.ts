import { z } from 'zod';

export const CreateEnquirySchema = z.object({
  title: z.string().trim().min(2).max(160),
  buyerId: z.uuid(),
  notes: z.string().trim().max(2000).optional(),
  lines: z.array(z.object({
    productId: z.uuid(),
    quantity: z.string().trim()
      .regex(/^\d{1,12}(\.\d{1,6})?$/, 'Enter a quantity with up to six decimal places')
      .refine((value) => /[1-9]/.test(value), 'Enter a quantity greater than zero'),
  })).min(1).max(20),
});

export type CreateEnquiry = z.infer<typeof CreateEnquirySchema>;

export interface Enquiry {
  id: string;
  title: string;
  buyerId: string;
  buyerName: string;
  notes: string | null;
  createdAt: string;
  lines: { id: string; productName: string; quantity: string; unit: string }[];
  quoteNumber: string | null; quoteStatus: string | null; hasProforma: boolean; orderNumber: string | null;
  packed: boolean; documents: 'none' | 'current' | 'stale' | null;
}

export type StageOutcome = 'open' | 'won' | 'lost';

/** Default stages for a new workspace; admins edit them under Company setup → Pipeline stages. */
export const DEFAULT_PIPELINE_STAGES: { name: string; sort_order: number; probability_pct: number; outcome: StageOutcome }[] = [
  { name: 'New enquiry', sort_order: 10, probability_pct: 10, outcome: 'open' },
  { name: 'Sampling', sort_order: 20, probability_pct: 25, outcome: 'open' },
  { name: 'Quoted', sort_order: 30, probability_pct: 40, outcome: 'open' },
  { name: 'Negotiation', sort_order: 40, probability_pct: 60, outcome: 'open' },
  { name: 'PI sent', sort_order: 50, probability_pct: 80, outcome: 'open' },
  { name: 'Won', sort_order: 60, probability_pct: 100, outcome: 'won' },
  { name: 'Lost', sort_order: 70, probability_pct: 0, outcome: 'lost' },
];

const money = z.string().trim().regex(/^\d{1,14}(\.\d{1,4})?$/, 'Enter an amount with up to four decimal places');

export const UpdateDealSchema = z.object({
  expectedVersion: z.number().int().positive(),
  stageId: z.uuid(),
  estimateValue: money.optional().or(z.literal('')),
  estimateCurrencyId: z.uuid().optional().or(z.literal('')),
  expectedClose: z.iso.date().optional().or(z.literal('')),
  nextStep: z.string().trim().max(240).optional(),
  nextStepDue: z.iso.date().optional().or(z.literal('')),
  competitors: z.string().trim().max(400).optional(),
  outcomeReason: z.string().trim().max(400).optional(),
});
export type UpdateDeal = z.infer<typeof UpdateDealSchema>;

export interface Deal {
  id: string; title: string; buyerName: string; ownerId: string; version: number;
  stageId: string; probabilityPct: number;
  /** Accepted or latest quotation total when one exists, otherwise the estimate. */
  value: string | null; currency: string | null; valueSource: 'quote' | 'estimate' | null;
  estimateValue: string | null; estimateCurrencyId: string | null;
  expectedClose: string | null; nextStep: string | null; nextStepDue: string | null;
  competitors: string | null; outcomeReason: string | null; quoteStatus: string | null;
}

export interface PipelineBoard {
  stages: { id: string; name: string; probabilityPct: number; outcome: StageOutcome; deals: Deal[];
    totals: { currency: string; value: string; weighted: string }[] }[];
}

export const SAMPLE_STATUSES = ['requested', 'in_production', 'dispatched', 'delivered', 'feedback'] as const;
export type SampleStatus = (typeof SAMPLE_STATUSES)[number];
export const SAMPLE_LABELS: Record<SampleStatus, string> = {
  requested: 'Requested', in_production: 'In production', dispatched: 'Dispatched', delivered: 'Delivered', feedback: 'Feedback received',
};

export const CreateSampleSchema = z.object({
  productId: z.uuid('Choose a product'),
  quantity: z.string().trim().regex(/^\d{1,9}(\.\d{1,3})?$/, 'Enter a quantity').refine((v) => /[1-9]/.test(v), 'Enter a quantity above zero'),
  purpose: z.string().trim().min(2, 'Say what the sample is for').max(240),
  costInr: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Enter a cost in rupees').optional().or(z.literal('')),
});
export type CreateSample = z.infer<typeof CreateSampleSchema>;

/** Moves a sample one step forward; dispatch needs courier and AWB, feedback needs the buyer's words. */
export const AdvanceSampleSchema = z.discriminatedUnion('to', [
  z.object({ to: z.literal('in_production'), version: z.number().int().positive() }),
  z.object({ to: z.literal('dispatched'), version: z.number().int().positive(), courier: z.string().trim().min(2).max(80), awb: z.string().trim().min(3).max(60) }),
  z.object({ to: z.literal('delivered'), version: z.number().int().positive() }),
  z.object({ to: z.literal('feedback'), version: z.number().int().positive(), feedback: z.string().trim().min(2).max(1000), approved: z.boolean() }),
]);
export type AdvanceSample = z.infer<typeof AdvanceSampleSchema>;

export interface Sample {
  id: string; version: number; productName: string; sku: string; quantity: string; unit: string; purpose: string;
  costInr: string | null; status: SampleStatus; courier: string | null; awb: string | null; dispatchedOn: string | null;
  deliveredOn: string | null; feedback: string | null; approved: boolean | null; createdAt: string;
}

export interface BuyerDuplicates {
  matches: { id: string; legalName: string; country: string; reason: 'similar name' | 'same website' }[];
  /** Possible duplicates owned by colleagues that this user cannot open. */
  hidden: number;
}
