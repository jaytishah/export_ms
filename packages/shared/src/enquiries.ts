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
}
