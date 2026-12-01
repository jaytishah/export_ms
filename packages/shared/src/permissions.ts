import { GROUP_LABELS, type MasterGroup } from './masters';

/** Permission catalogue. Strings are `area.action`. */
const masterPerms = (Object.keys(GROUP_LABELS) as MasterGroup[]).flatMap((g) => [
  { key: `${g}.read`, label: `View ${GROUP_LABELS[g].toLowerCase()}` },
  { key: `${g}.write`, label: `Create, edit and archive ${GROUP_LABELS[g].toLowerCase()}` },
]);

export const PERMISSIONS = [
  ...masterPerms,
  { key: 'bank.view_full', label: 'See full bank account numbers' },
  { key: 'export.csv', label: 'Export lists to CSV' },
  { key: 'imports.run', label: 'Run data imports and rollbacks' },
  { key: 'sales.approve', label: 'Approve quotations' },
  { key: 'sales.approve_exception', label: 'Approve quotations below the margin floor or above the value limit' },
  { key: 'documents.issue', label: 'Issue export documents' },
  { key: 'purchase.read', label: 'View purchase orders and goods receipts' },
  { key: 'purchase.write', label: 'Draft purchase orders and record goods receipts' },
  { key: 'purchase.approve', label: 'Approve purchase orders' },
  { key: 'shipments.read', label: 'View shipments, bookings and milestones' },
  { key: 'shipments.write', label: 'Book shipments and record milestones' },
  { key: 'finance.read', label: 'View export realisation and remittances' },
  { key: 'finance.write', label: 'Record remittances from buyers' },
  { key: 'leads.read', label: 'View the leads inbox' },
  { key: 'leads.write', label: 'Work, convert and capture leads' },
  { key: 'production.read', label: 'View bills of materials and work orders' },
  { key: 'production.write', label: 'Maintain BOMs, run work orders, issue material and report output' },
  { key: 'inventory.read', label: 'View stock and goods receipts' },
  { key: 'inventory.write', label: 'Record goods receipts and stock movements' },
  { key: 'audit.read', label: 'View the tenant-wide audit log' },
  { key: 'custom_fields.manage', label: 'Manage custom fields' },
  { key: 'admin.users', label: 'Invite users and assign roles' },
  { key: 'admin.roles', label: 'Edit roles and permissions' },
  { key: 'admin.settings', label: 'Edit workspace settings' },
  { key: 'admin.jobs', label: 'Review failed jobs and replay them' },
] as const;

export type Permission = (typeof PERMISSIONS)[number]['key'] | `${MasterGroup}.${'read' | 'write'}`;
export const ALL_PERMISSIONS = PERMISSIONS.map((p) => p.key) as string[];

const readAll = (Object.keys(GROUP_LABELS) as MasterGroup[]).map((g) => `${g}.read`);

export interface RoleTemplate {
  key: string;
  name: string;
  permissions: string[];
  scope: 'all' | 'own';
  mfaRequired: boolean;
}

/** ExportOS §13 role templates, seeded per tenant and editable afterwards. */
export const ROLE_TEMPLATES: RoleTemplate[] = [
  { key: 'owner', name: 'Owner', permissions: ALL_PERMISSIONS, scope: 'all', mfaRequired: true },
  { key: 'tenant_admin', name: 'Tenant admin', permissions: ALL_PERMISSIONS, scope: 'all', mfaRequired: true },
  { key: 'sales_manager', name: 'Sales manager', permissions: [...readAll, 'leads.read', 'leads.write', 'buyers.write', 'sales.approve', 'purchase.read', 'shipments.read', 'finance.read', 'export.csv'], scope: 'all', mfaRequired: false },
  { key: 'sales_exec', name: 'Sales executive', permissions: ['leads.read', 'leads.write', 'buyers.read', 'buyers.write', 'products.read', 'reference.read', 'company.read'], scope: 'own', mfaRequired: false },
  { key: 'documentation', name: 'Documentation', permissions: [...readAll, 'products.write', 'reference.write', 'documents.issue', 'shipments.read', 'shipments.write', 'export.csv'], scope: 'all', mfaRequired: false },
  { key: 'purchase', name: 'Purchase', permissions: [...readAll, 'partners.write', 'purchase.read', 'purchase.write', 'inventory.read', 'export.csv'], scope: 'all', mfaRequired: false },
  { key: 'production', name: 'Production', permissions: ['products.read', 'reference.read', 'company.read', 'inventory.read', 'inventory.write', 'production.read', 'production.write'], scope: 'all', mfaRequired: false },
  { key: 'warehouse', name: 'Warehouse', permissions: ['products.read', 'reference.read', 'company.read', 'partners.read', 'purchase.read', 'inventory.read', 'inventory.write', 'shipments.read'], scope: 'all', mfaRequired: false },
  { key: 'logistics', name: 'Logistics', permissions: [...readAll, 'partners.write', 'shipments.read', 'shipments.write'], scope: 'all', mfaRequired: false },
  { key: 'accounts', name: 'Accounts', permissions: [...readAll, 'company.write', 'reference.write', 'bank.view_full', 'purchase.read', 'shipments.read', 'finance.read', 'finance.write', 'export.csv'], scope: 'all', mfaRequired: true },
  { key: 'compliance', name: 'Compliance', permissions: [...readAll, 'reference.write', 'products.write', 'audit.read', 'export.csv'], scope: 'all', mfaRequired: false },
  { key: 'auditor', name: 'Auditor (read-only)', permissions: [...readAll, 'audit.read', 'purchase.read', 'shipments.read', 'finance.read', 'export.csv'], scope: 'all', mfaRequired: false },
];
