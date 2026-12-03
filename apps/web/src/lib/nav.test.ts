import { describe, expect, it } from 'vitest';
import { ADMIN, ALL_PAGES, TABS, activeNav, canSee, tabHref, visibleItems, type NavTab } from './nav';

const tab = (label: string) => TABS.find((t) => t.label === label) as NavTab;
const WAREHOUSE = ['products.read', 'reference.read', 'company.read', 'partners.read', 'purchase.read', 'inventory.read', 'inventory.write', 'shipments.read'];
const SALES_EXEC = ['leads.read', 'leads.write', 'buyers.read', 'buyers.write', 'products.read', 'reference.read', 'company.read'];

describe('nav model', () => {
  it('keeps every page the old sidebar linked to', () => {
    const hrefs = [...TABS.flatMap((t) => t.items), ...ADMIN].map((i) => i.href).sort();
    expect(hrefs).toEqual([
      '/masters/buyer', '/masters/contact', '/sales/enquiries', '/leads', '/calendar', '/sales/pipeline', '/masters/pipeline_stage',
      '/sales/quotations', '/campaigns', '/sales/orders', '/masters/party', '/purchasing', '/masters/product', '/inventory',
      '/production', '/quality', '/masters/exporter_licence', '/masters/rule', '/documents', '/tools', '/masters/port', '/shipments',
      '/masters/fx_rate', '/masters/bank_account', '/finance', '/finance#incentives', '/audit', '/admin/jobs', '/assistant',
      '/masters', '/imports', '/integrations', '/settings',
    ].sort());
    expect(TABS.map((t) => t.label)).toEqual(['Sales', 'Orders & stock', 'Shipping', 'Money']);
    expect(ALL_PAGES[0]).toEqual({ label: 'Home', href: '/' });
    expect(ALL_PAGES).toHaveLength(34);
  });

  it('maps deep paths to their tab and sub-tab', () => {
    const at = (p: string) => { const a = activeNav(p); return [a.tab?.label, a.item?.label]; };
    expect(at('/sales/enquiries/abc/print/quote')).toEqual(['Sales', 'Enquiries']);
    expect(at('/masters/buyer/123')).toEqual(['Sales', 'Buyers']);
    expect(at('/production/boms/new')).toEqual(['Orders & stock', 'Production']);
    expect(at('/inventory/counts/7')).toEqual(['Orders & stock', 'Stock']);
    expect(at('/masters/party')).toEqual(['Orders & stock', 'Suppliers']);
    expect(at('/finance')).toEqual(['Money', 'Ledger & realisation']);
  });

  it('treats admin paths as the ⚙ menu, with no tab', () => {
    expect(activeNav('/masters/hs_code')).toEqual({ tab: null, item: ADMIN.find((i) => i.label === 'All records'), admin: true });
    expect(activeNav('/audit')).toMatchObject({ tab: null, admin: true });
  });

  it('matches nothing on Home or across a segment boundary', () => {
    expect(activeNav('/')).toEqual({ tab: null, item: null, admin: false });
    expect(activeNav('/sales/enquiriesX')).toEqual({ tab: null, item: null, admin: false });
  });

  it('hides tabs a warehouse user has nothing in, and sends the tab to the first allowed page', () => {
    expect(TABS.filter((t) => visibleItems(t.items, WAREHOUSE).length).map((t) => t.label)).toEqual(['Orders & stock', 'Shipping', 'Money']);
    expect(tabHref(tab('Orders & stock'), WAREHOUSE)).toBe('/purchasing');
    expect(tabHref(tab('Sales'), WAREHOUSE)).toBeNull();
  });

  it('gives a sales executive the sales pages but not admin tools', () => {
    expect(tabHref(tab('Sales'), SALES_EXEC)).toBe('/sales/enquiries');
    expect(tabHref(tab('Orders & stock'), SALES_EXEC)).toBe('/sales/orders');
    const admin = visibleItems(ADMIN, SALES_EXEC).map((i) => i.label);
    expect(admin).not.toContain('Audit log');
    expect(admin).not.toContain('Background jobs');
    expect(admin).not.toContain('Imports');
    expect(admin).toContain('Settings');
  });

  it('needs every listed permission', () => {
    expect(canSee({ label: 'x', href: '/x', perm: ['buyers.read', 'products.read'] }, ['buyers.read'])).toBe(false);
    expect(canSee({ label: 'x', href: '/x', perm: ['buyers.read', 'products.read'] }, ['buyers.read', 'products.read'])).toBe(true);
    expect(canSee({ label: 'x', href: '/x' }, [])).toBe(true);
  });

  it('still reports the active item when permissions hide it', () => {
    const { item } = activeNav('/sales/orders');
    expect(item?.label).toBe('Sales orders');
    expect(visibleItems(tab('Orders & stock').items, WAREHOUSE)).not.toContain(item);
  });
});
