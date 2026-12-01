import { z } from 'zod';

/** Request contracts shared by web and api. */
export const PasswordSchema = z.string().min(10, 'At least 10 characters').max(200);

export const SignupSchema = z.object({
  companyName: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(120),
  email: z.email(),
  password: PasswordSchema,
});
export const LoginSchema = z.object({ email: z.email(), password: z.string().min(1).max(200) });
export const MfaCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Six digits').optional(),
  recoveryCode: z.string().trim().min(8).max(40).optional(),
}).refine((v) => v.code || v.recoveryCode, 'Enter a code');
export const SwitchTenantSchema = z.object({ tenantId: z.uuid() });
export const AcceptInviteSchema = z.object({ token: z.string().min(20), name: z.string().trim().min(2).max(120), password: PasswordSchema });
export const InviteSchema = z.object({ email: z.email(), name: z.string().trim().min(2).max(120), roleIds: z.array(z.uuid()).min(1) });
export const MemberUpdateSchema = z.object({ roleIds: z.array(z.uuid()).min(1).optional(), status: z.enum(['active', 'disabled']).optional() });
export const RoleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  permissions: z.array(z.string()).max(200),
  scope: z.enum(['all', 'own']),
  mfaRequired: z.boolean(),
});
export const ArchiveSchema = z.object({ reason: z.string().trim().min(3).max(500) });
export const CustomFieldSchema = z.object({
  entityType: z.string().min(1),
  key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, 'lower_snake_case'),
  label: z.string().trim().min(1).max(80),
  type: z.enum(['text', 'decimal', 'date', 'bool', 'select']),
  options: z.array(z.string().trim().min(1)).max(100).nullable().optional(),
  required: z.boolean().default(false),
});
export const SavedViewSchema = z.object({
  entityType: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  state: z.record(z.string(), z.unknown()),
  isShared: z.boolean().default(false),
});
export const CommentSchema = z.object({
  subjectType: z.string().min(1),
  subjectId: z.uuid(),
  body: z.string().trim().min(1).max(5000),
  mentions: z.array(z.uuid()).max(20).default([]),
});
export const SettingsSchema = z.object({
  modes: z.array(z.enum(['export', 'import', 'domestic', 'merchant', 'services'])).min(1),
  numberStyle: z.enum(['indian', 'intl']),
  timezone: z.string().min(3).max(60),
  /** Quotation approval rules (8.3.2). Breaching either needs `sales.approve_exception`. */
  approvals: z.object({
    marginFloorPct: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, 'Enter a percentage below 100').optional().or(z.literal('')),
    valueLimitInr: z.string().trim().regex(/^\d{1,14}(\.\d{1,2})?$/, 'Enter an amount in rupees').optional().or(z.literal('')),
  }).optional(),
});

export interface MeResponse {
  user: { id: string; email: string; name: string };
  mfa: 'ok' | 'verify' | 'enrol';
  tenant: { id: string; name: string; settings: z.infer<typeof SettingsSchema> } | null;
  tenants: { id: string; name: string }[];
  roles: string[];
  permissions: string[];
  scope: 'all' | 'own';
}

export interface ListResponse<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Mutation response contract (ARCHITECTURE §3). */
export interface MutationResponse {
  id: string;
  version: number;
  warnings: string[];
}

/** Subjects a task can hang off; each has its own access check in the API. */
export const TASK_SUBJECTS = ['sales.opportunity', 'sales.lead'] as const;
export type TaskSubject = (typeof TASK_SUBJECTS)[number];

export const CreateTaskSchema = z.object({
  subjectType: z.enum(TASK_SUBJECTS),
  subjectId: z.uuid(),
  title: z.string().trim().min(2, 'Describe the task').max(200),
  assigneeId: z.uuid().optional().or(z.literal('')),
  dueDate: z.iso.date().optional().or(z.literal('')),
});
export type CreateTask = z.infer<typeof CreateTaskSchema>;
export const UpdateTaskSchema = z.object({ version: z.number().int().positive(), done: z.boolean() });

export interface Task {
  id: string; version: number; subjectType: TaskSubject; subjectId: string; subjectTitle: string;
  title: string; assigneeId: string | null; assigneeName: string | null; dueDate: string | null;
  doneAt: string | null; createdAt: string;
}
export interface Person { userId: string; name: string }
