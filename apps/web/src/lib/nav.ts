/**
 * Left navigation grouped by the 9 feature-map domains. Items without `href` are not built yet and show the
 * stage they arrive in (FEATURE_COVERAGE.md), so the map of the product is visible from day one.
 */
export interface NavItem {
  label: string;
  href?: string;
  stage: number;
  perm?: string | string[];
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: 'Sales & growth', items: [
    { label: 'Buyers', href: '/masters/buyer', stage: 1, perm: 'buyers.read' },
    { label: 'Contacts', href: '/masters/contact', stage: 1, perm: 'buyers.read' },
    { label: 'Enquiries', href: '/sales/enquiries', stage: 2, perm: ['buyers.read', 'products.read'] },
    { label: 'Leads inbox', href: '/leads', stage: 6, perm: 'leads.read' },
    { label: 'Calendar & targets', href: '/calendar', stage: 6, perm: 'leads.read' },
    { label: 'Deals pipeline', href: '/sales/pipeline', stage: 2, perm: ['buyers.read', 'products.read'] },
    { label: 'Pipeline stages', href: '/masters/pipeline_stage', stage: 2, perm: 'company.read' },
    { label: 'Costing & quotes', href: '/sales/quotations', stage: 2, perm: ['buyers.read', 'products.read'] },
    { label: 'Campaigns', href: '/campaigns', stage: 6, perm: 'buyers.read' },
  ] },
  { label: 'Orders & procurement', items: [
    { label: 'Sales orders', href: '/sales/orders', stage: 2, perm: ['buyers.read', 'products.read'] },
    { label: 'Suppliers & partners', href: '/masters/party', stage: 1, perm: 'partners.read' },
    { label: 'Purchasing', href: '/purchasing', stage: 3, perm: 'purchase.read' },
  ] },
  { label: 'Inventory & manufacturing', items: [
    { label: 'Products', href: '/masters/product', stage: 1, perm: 'products.read' },
    { label: 'Packing', stage: 2 },
    { label: 'Stock', href: '/inventory', stage: 3, perm: 'inventory.read' },
    { label: 'Production', href: '/production', stage: 3, perm: 'production.read' },
    { label: 'Quality', href: '/quality', stage: 3, perm: 'production.read' },
  ] },
  { label: 'Documentation & compliance', items: [
    { label: 'Licences & registrations', href: '/masters/exporter_licence', stage: 1, perm: 'company.read' },
    { label: 'Regulatory rules', href: '/masters/rule', stage: 1, perm: 'reference.read' },
    { label: 'Document vault', href: '/documents', stage: 2, perm: ['buyers.read', 'products.read'] },
    { label: 'Calculators', href: '/tools', stage: 3 },
    { label: 'Customs & GST', stage: 4 },
  ] },
  { label: 'Freight & logistics', items: [
    { label: 'Ports', href: '/masters/port', stage: 1, perm: 'reference.read' },
    { label: 'Shipments', href: '/shipments', stage: 4, perm: 'shipments.read' },
    { label: 'Freight RFQs', stage: 4 },
  ] },
  { label: 'Finance & realisation', items: [
    { label: 'Exchange rates', href: '/masters/fx_rate', stage: 1, perm: 'reference.read' },
    { label: 'Bank accounts', href: '/masters/bank_account', stage: 1, perm: 'company.read' },
    { label: 'Ledger & realisation', href: '/finance', stage: 5, perm: 'finance.read' },
    { label: 'Incentives', href: '/finance#incentives', stage: 5, perm: 'finance.read' },
  ] },
  { label: 'Communications & service', items: [
    { label: 'Inbox', stage: 6 },
    { label: 'Case desk', stage: 6 },
  ] },
  { label: 'Intelligence & controls', items: [
    { label: 'Audit log', href: '/audit', stage: 1, perm: 'audit.read' },
    { label: 'Background jobs', href: '/admin/jobs', stage: 1, perm: 'admin.jobs' },
    { label: 'Workflows & AI', href: '/assistant', stage: 6, perm: 'buyers.read' },
  ] },
  { label: 'Platform', items: [
    { label: 'All master data', href: '/masters', stage: 1 },
    { label: 'Imports', href: '/imports', stage: 1, perm: 'imports.run' },
    { label: 'Integrations', href: '/integrations', stage: 7 },
    { label: 'Settings', href: '/settings', stage: 1 },
  ] },
];
