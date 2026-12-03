/**
 * Top navigation: Home, four tabs with a sub-tab row each, and the ⚙ menu for admin pages.
 * Modules not built yet are listed in docs/FEATURE_COVERAGE.md, not here.
 */
export interface NavItem {
  label: string;
  href: string;
  /** Every listed permission is needed to see the item. */
  perm?: string | string[];
}
export interface NavTab {
  label: string;
  items: NavItem[];
}

const TRADE = ['buyers.read', 'products.read'];

export const TABS: NavTab[] = [
  { label: 'Sales', items: [
    { label: 'Enquiries', href: '/sales/enquiries', perm: TRADE },
    { label: 'Deals', href: '/sales/pipeline', perm: TRADE },
    { label: 'Quotes', href: '/sales/quotations', perm: TRADE },
    { label: 'Leads', href: '/leads', perm: 'leads.read' },
    { label: 'Calendar', href: '/calendar', perm: 'leads.read' },
    { label: 'Campaigns', href: '/campaigns', perm: 'buyers.read' },
    { label: 'Buyers', href: '/masters/buyer', perm: 'buyers.read' },
    { label: 'Contacts', href: '/masters/contact', perm: 'buyers.read' },
  ] },
  { label: 'Orders & stock', items: [
    { label: 'Sales orders', href: '/sales/orders', perm: TRADE },
    { label: 'Purchasing', href: '/purchasing', perm: 'purchase.read' },
    { label: 'Suppliers', href: '/masters/party', perm: 'partners.read' },
    { label: 'Products', href: '/masters/product', perm: 'products.read' },
    { label: 'Stock', href: '/inventory', perm: 'inventory.read' },
    { label: 'Production', href: '/production', perm: 'production.read' },
    { label: 'Quality', href: '/quality', perm: 'production.read' },
  ] },
  { label: 'Shipping', items: [
    { label: 'Shipments', href: '/shipments', perm: 'shipments.read' },
    { label: 'Documents', href: '/documents', perm: TRADE },
    { label: 'Licences', href: '/masters/exporter_licence', perm: 'company.read' },
    { label: 'Ports', href: '/masters/port', perm: 'reference.read' },
    { label: 'Calculators', href: '/tools' },
  ] },
  { label: 'Money', items: [
    { label: 'Ledger & realisation', href: '/finance', perm: 'finance.read' },
    { label: 'Incentives', href: '/finance#incentives', perm: 'finance.read' },
    { label: 'Exchange rates', href: '/masters/fx_rate', perm: 'reference.read' },
    { label: 'Bank accounts', href: '/masters/bank_account', perm: 'company.read' },
  ] },
];

export const ADMIN: NavItem[] = [
  { label: 'Settings', href: '/settings' },
  { label: 'All records', href: '/masters' },
  { label: 'Imports', href: '/imports', perm: 'imports.run' },
  { label: 'Pipeline stages', href: '/masters/pipeline_stage', perm: 'company.read' },
  { label: 'Regulatory rules', href: '/masters/rule', perm: 'reference.read' },
  { label: 'Audit log', href: '/audit', perm: 'audit.read' },
  { label: 'Background jobs', href: '/admin/jobs', perm: 'admin.jobs' },
  { label: 'Integrations', href: '/integrations' },
  { label: 'Workflows & AI', href: '/assistant', perm: 'buyers.read' },
];

export const ALL_PAGES: NavItem[] = [{ label: 'Home', href: '/' }, ...TABS.flatMap((t) => t.items), ...ADMIN];

export const canSee = (item: NavItem, permissions: string[]) => [item.perm ?? []].flat().every((p) => permissions.includes(p));

export const visibleItems = (items: NavItem[], permissions: string[]) => items.filter((i) => canSee(i, permissions));

export const tabHref = (tab: NavTab, permissions: string[]) => visibleItems(tab.items, permissions)[0]?.href ?? null;

/** The tab and item for a path: the longest href it equals or sits under. Anchor items (`#…`) never match. */
export function activeNav(path: string): { tab: NavTab | null; item: NavItem | null; admin: boolean } {
  let best: { tab: NavTab | null; item: NavItem | null; admin: boolean } = { tab: null, item: null, admin: false };
  const consider = (item: NavItem, tab: NavTab | null) => {
    if (item.href.includes('#') || !(path === item.href || path.startsWith(`${item.href}/`))) return;
    if (!best.item || item.href.length > best.item.href.length) best = { tab, item, admin: !tab };
  };
  for (const t of TABS) for (const i of t.items) consider(i, t);
  for (const i of ADMIN) consider(i, null);
  return best;
}
