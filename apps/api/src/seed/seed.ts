import { config } from '../config';
import 'reflect-metadata';
import { eq } from 'drizzle-orm';
import { sysDb, closeDb } from '../db/client';
import { mfaFactor, user } from '../db/schema';
import { AuthService } from '../core/auth';
import { runAsSystem, runInTenant, systemCtx } from '../core/context';
import { ensureStorage } from '../core/files';
import { seal, uuidv7 } from '../core/util';
import { MastersService, specOf, tableOf } from '../modules/masters';

/**
 * Demo + reference seed. All identifiers and regulatory values are FICTITIOUS SAMPLES (D-30):
 * rule rows carry is_sample = true and show "verify before go-live" in the UI.
 */
export const DEMO = {
  password: 'Demo@12345!',
  /** Fixed TOTP seed for the demo owner so the e2e test and a reviewer can sign in. Demo only. */
  ownerTotpSecret: 'JBSWY3DPEHPK3PXP',
};

const masters = new MastersService();

async function idOf(kind: string, field: string, value: string): Promise<string> {
  const t = tableOf(kind);
  const { db } = await import('../core/context');
  const [r] = await db().select({ id: t.id }).from(t).where(eq(t[field], value)).limit(1);
  if (!r) throw new Error(`seed: ${kind}.${field}=${value} not found`);
  return r.id as string;
}

async function make(kind: string, data: Record<string, unknown>) {
  return (await masters.create(kind, data)).id;
}

const COUNTRIES: [string, string, string][] = [
  ['IN', 'India', 'Low'], ['AE', 'United Arab Emirates', 'Low'], ['SA', 'Saudi Arabia', 'Low'], ['OM', 'Oman', 'Low'],
  ['QA', 'Qatar', 'Low'], ['KW', 'Kuwait', 'Low'], ['US', 'United States', 'Low'], ['GB', 'United Kingdom', 'Low'],
  ['DE', 'Germany', 'Low'], ['NL', 'Netherlands', 'Low'], ['FR', 'France', 'Low'], ['IT', 'Italy', 'Low'],
  ['ES', 'Spain', 'Low'], ['AU', 'Australia', 'Low'], ['CA', 'Canada', 'Low'], ['SG', 'Singapore', 'Low'],
  ['JP', 'Japan', 'Low'], ['KR', 'South Korea', 'Low'], ['CN', 'China', 'Medium'], ['BD', 'Bangladesh', 'Medium'],
  ['LK', 'Sri Lanka', 'Medium'], ['NP', 'Nepal', 'Medium'], ['KE', 'Kenya', 'Medium'], ['TZ', 'Tanzania', 'Medium'],
  ['NG', 'Nigeria', 'High'], ['ZA', 'South Africa', 'Medium'], ['BR', 'Brazil', 'Medium'], ['MX', 'Mexico', 'Medium'],
  ['RU', 'Russia', 'High'], ['IR', 'Iran', 'Embargoed'], ['KP', 'North Korea', 'Embargoed'],
];
const CURRENCIES: [string, string, number][] = [
  ['INR', 'Indian Rupee', 2], ['USD', 'US Dollar', 2], ['EUR', 'Euro', 2], ['GBP', 'Pound Sterling', 2], ['AED', 'UAE Dirham', 2],
  ['SAR', 'Saudi Riyal', 2], ['JPY', 'Japanese Yen', 0], ['CNY', 'Chinese Yuan', 2], ['AUD', 'Australian Dollar', 2],
  ['CAD', 'Canadian Dollar', 2], ['SGD', 'Singapore Dollar', 2],
];
const PORTS: [string, string, string, string][] = [
  ['INMUN1', 'Mundra', 'IN', 'sea'], ['INNSA1', 'Nhava Sheva (JNPT)', 'IN', 'sea'], ['INPAV1', 'Pipavav', 'IN', 'sea'],
  ['INMAA1', 'Chennai', 'IN', 'sea'], ['INCCU1', 'Kolkata', 'IN', 'sea'], ['INTKD6', 'ICD Tughlakabad', 'IN', 'icd'],
  ['INBOM4', 'Mumbai Air Cargo', 'IN', 'air'], ['AEJEA', 'Jebel Ali', 'AE', 'sea'], ['AEAUH', 'Abu Dhabi (Khalifa)', 'AE', 'sea'],
  ['SAJED', 'Jeddah', 'SA', 'sea'], ['USNYC', 'New York', 'US', 'sea'], ['GBFXT', 'Felixstowe', 'GB', 'sea'],
  ['DEHAM', 'Hamburg', 'DE', 'sea'], ['NLRTM', 'Rotterdam', 'NL', 'sea'], ['SGSIN', 'Singapore', 'SG', 'sea'],
];
const UOMS: [string, string, string][] = [
  ['BOX', 'Box', 'BOX'], ['PCS', 'Pieces', 'PCS'], ['NOS', 'Numbers', 'NOS'], ['KGS', 'Kilograms', 'KGS'], ['MTS', 'Metric tonnes', 'MTS'],
  ['SQM', 'Square metres', 'SQM'], ['MTR', 'Metres', 'MTR'], ['LTR', 'Litres', 'LTR'], ['SET', 'Sets', 'SET'], ['CTN', 'Cartons', 'CTN'],
];
const HS: [string, string][] = [
  ['69072100', 'Ceramic flags and paving, hearth or wall tiles; water absorption ≤ 0.5% by weight (SAMPLE mapping, verify)'],
  ['69072200', 'Ceramic tiles; water absorption > 0.5% but ≤ 10% by weight (SAMPLE, verify)'],
  ['09041110', 'Pepper, neither crushed nor ground (SAMPLE, verify)'],
  ['09093129', 'Cumin seeds, other (SAMPLE, verify)'],
  ['52081190', 'Woven fabrics of cotton, unbleached, other (SAMPLE, verify)'],
];
const INCOTERMS: [string, string][] = [
  ['EXW', 'Ex Works'], ['FCA', 'Free Carrier'], ['FAS', 'Free Alongside Ship'], ['FOB', 'Free On Board'], ['CFR', 'Cost and Freight'],
  ['CIF', 'Cost, Insurance and Freight'], ['CPT', 'Carriage Paid To'], ['CIP', 'Carriage and Insurance Paid To'],
  ['DAP', 'Delivered at Place'], ['DPU', 'Delivered at Place Unloaded'], ['DDP', 'Delivered Duty Paid'],
];
const PAYMENT_TERMS: [string, string, string][] = [
  ['ADV100', '100% advance TT', '100% advance by telegraphic transfer before dispatch.'],
  ['ADV30CAD70', '30% advance, 70% CAD', '30% advance by TT; balance 70% cash against documents through bank.'],
  ['LCSIGHT', 'LC at sight', 'Irrevocable letter of credit payable at sight.'],
  ['DA60', 'D/A 60 days', 'Documents against acceptance, 60 days from B/L date.'],
];
const CONTAINERS: [string, string, string, string, string, string, string][] = [
  ['20GP', '20 ft general purpose', '589.80', '235.20', '239.30', '28200', '33.200'],
  ['40GP', '40 ft general purpose', '1203.20', '235.20', '239.30', '26700', '67.700'],
  ['40HC', '40 ft high cube', '1203.20', '235.20', '269.80', '26500', '76.300'],
  ['20RF', '20 ft reefer', '544.40', '228.60', '226.80', '27400', '28.300'],
];

/** Platform reference data (tenant_id NULL). Idempotent. */
export async function seedReference() {
  await runAsSystem(async () => {
    const { db } = await import('../core/context');
    const t = tableOf('country');
    const [any] = await db().select({ id: t.id }).from(t).limit(1);
    if (any) return;
    for (const [code, name, risk_tier] of COUNTRIES) await make('country', { code, name, risk_tier });
    for (const [code, name, minor_units] of CURRENCIES) await make('currency', { code, name, minor_units });
    for (const [unlocode, name, cc, kind] of PORTS) await make('port', { unlocode, name, kind, country_id: await idOf('country', 'code', cc) });
    for (const [code, name, uqc] of UOMS) await make('uom', { code, name, uqc });
    for (const [code, description] of HS) await make('hs_code', { code, description, edition: 'HS2022', valid_from: '2022-01-01', export_policy: 'Free', source_ref: 'DGFT ITC(HS) 2022 Schedule 2 (SAMPLE: verify)' });
    for (const [code, name] of INCOTERMS) await make('term', { kind: 'incoterm', code, name, printed_text: `${code} (Incoterms® 2020) ${name}` });
    for (const [code, name, printed_text] of PAYMENT_TERMS) await make('term', { kind: 'payment', code, name, printed_text });
    // Contract clauses are reference data loaded by migration 0011, which runs before every seed.
    for (const [code, name, length_cm, width_cm, height_cm, max_payload_kg, cbm] of CONTAINERS) {
      await make('container_type', { code, name, length_cm, width_cm, height_cm, max_payload_kg, cbm });
    }
    const sample = { is_sample: true, jurisdiction: 'IN', source_ref: 'SAMPLE value for demo; verify against current notification before go-live' };
    const rules: Record<string, unknown>[] = [
      // FEMA realisation period by shipment date: 9 months; 15 during the Nov 2025 relief; 9 (12 for INR invoices) from 1 Oct 2026.
      { kind: 'fema_realisation', key: 'goods', value: { months: 9 }, valid_from: '2015-04-01', valid_to: '2025-10-31', source_ref: 'FEMA 23(R)/2015-RB Reg 9 (SAMPLE: verify)' },
      { kind: 'fema_realisation', key: 'goods', value: { months: 15, advance_window_years: 3 }, valid_from: '2025-11-01', valid_to: '2026-09-30', source_ref: 'RBI trade relief, FEMA Second Amendment Regulations 2025 (SAMPLE: verify dates)' },
      { kind: 'fema_realisation', key: 'goods', value: { months: 9, inr_months: 12 }, valid_from: '2026-10-01', source_ref: 'FEMA (Export and Import of Goods and Services) Regulations 2026, Reg 5 and amendment FEMA 23(R)/(1)/2026-RB; https://rbi.org.in/Scripts/BS_FemaNotifications.aspx?Id=13277 (SAMPLE: verify)' },
      { kind: 'lc_presentation_default', key: 'ucp600', value: { days: 21 }, valid_from: '2007-07-01' },
      { kind: 'lut_renewal', key: 'annual', value: { due: '03-31', warn_days: [30, 15, 7] }, valid_from: '2017-07-01' },
      { kind: 'licence_expiry_warn', key: 'default', value: { days: [60, 30, 7] }, valid_from: '2020-01-01' },
      { kind: 'merchant_export_window', key: 'gst_0_1pct', value: { days: 90 }, valid_from: '2017-10-23' },
      { kind: 'gst_lut_export', key: 'rule96a', value: { months: 3, pay_days: 15 }, valid_from: '2017-07-01', source_ref: 'CGST Rules 2017, Rule 96A(1)(a) (SAMPLE: verify)' },
      { kind: 'gst_rate', key: 'HSN:6907', value: { rate: '18' }, valid_from: '2017-07-01' },
      // RoDTEP runs to 31 Dec 2026 (DGFT Notification 41/2026-27) unless extended; extend valid_to when DGFT does.
      { kind: 'rodtep_rate', key: 'ITCHS:69072100', value: { rate_pct: '1.00', cap_per_uqc: null, uqc: 'SQM' }, valid_from: '2026-04-01', valid_to: '2026-12-31', source_ref: 'DGFT Appendix 4R; scheme to 31 Dec 2026 per Notification 41/2026-27 (SAMPLE: verify rate)' },
      { kind: 'drawback_rate', key: 'DBK:6907', value: { rate_pct: '1.20', cap_per_unit: null }, valid_from: '2026-04-01', source_ref: 'CBIC All Industry Rates, Notification 77/2023-Customs (N.T.) as amended (SAMPLE: verify rate)' },
      { kind: 'customs_fx', key: 'USD', value: { export_rate: '84.50' }, valid_from: '2026-11-01' },
    ];
    for (const r of rules) await make('rule', { ...sample, ...r });
    await make('fx_rate', {
      currency_id: await idOf('currency', 'code', 'USD'), rate_type: 'customs', rate: '84.500000', valid_on: '2026-11-01',
      source: 'SAMPLE customs notified rate', is_sample: true,
    });
  }, { permissions: new Set(['*']) });
}

interface TenantSeed {
  tenantName: string;
  emailDomain: string;
  entity: { legal_name: string; pan: string; iec: string; state_code: string; address: string };
  buyerName: string;
  buyerCountry: string;
  ownerMfa?: boolean;
}

/** One exporter tenant with masters, users and roles. Returns ids for tests. Idempotent per owner email. */
export async function seedTenant(s: TenantSeed) {
  const auth = new AuthService();
  const ownerEmail = `owner@${s.emailDomain}`;
  const [existing] = await sysDb().select().from(user).where(eq(user.email, ownerEmail));
  if (existing) return null;

  const ownerId = await auth.createUser(ownerEmail, 'Demo Owner', DEMO.password);
  const tenantId = await auth.createTenant(s.tenantName, ownerId);
  if (s.ownerMfa) {
    await sysDb().insert(mfaFactor).values({ id: uuidv7(), user_id: ownerId, secret_enc: seal(DEMO.ownerTotpSecret), confirmed_at: new Date() });
  }
  const salesId = await auth.createUser(`sales@${s.emailDomain}`, 'Demo Sales Exec', DEMO.password);

  const ids = await runInTenant({ ...systemCtx(tenantId, 'seed'), actorType: 'user', userId: ownerId }, async () => {
    const { db } = await import('../core/context');
    const { membership, role } = await import('../db/schema');
    const [salesRole] = await db().select().from(role).where(eq(role.key, 'sales_exec'));
    await db().insert(membership).values({ id: uuidv7(), tenant_id: tenantId, user_id: salesId, role_ids: [salesRole!.id] });

    const entityId = await make('legal_entity', { ...s.entity, star_status: 'None', aeo_status: 'None' });
    const gstinId = await make('gst_registration', {
      legal_entity_id: entityId, gstin: `${s.entity.state_code}${s.entity.pan}1Z5`, state_code: s.entity.state_code, address: s.entity.address, is_primary: true,
    });
    await make('lut', { gst_registration_id: gstinId, fy: '2026-27', arn: 'AD240000000000X', valid_from: '2026-04-01', valid_to: '2027-03-31' });
    await make('exporter_licence', { legal_entity_id: entityId, kind: 'IEC', number: s.entity.iec, issuer: 'DGFT (sample)' });
    // RCMC expiring in ~40 days so the clock engine shows a warning in the demo.
    const rcmcExpiry = new Date(Date.now() + 40 * 86400_000).toISOString().slice(0, 10);
    await make('exporter_licence', { legal_entity_id: entityId, kind: 'RCMC', number: 'CAPEXIL/RCMC/SAMPLE/0001', issuer: 'CAPEXIL (sample)', valid_from: '2024-04-01', valid_to: rcmcExpiry });
    await make('bank_account', {
      legal_entity_id: entityId, bank_name: 'Sample Bank Ltd', branch: 'Morbi', account_no: '000123456789', ifsc: 'SAMP0001234',
      swift: 'SAMPINBB', ad_code: '0000000', port_codes: ['INMUN1'], currency_id: await idOf('currency', 'code', 'INR'), is_default: true,
    });
    await make('location', { legal_entity_id: entityId, name: 'Morbi plant', kind: 'plant', state_code: s.entity.state_code, address: s.entity.address });
    await make('signatory', { legal_entity_id: entityId, name: 'Demo Owner', designation: 'Director', email: ownerEmail });
    for (const doc_type of ['quotation', 'proforma_invoice', 'sales_order', 'commercial_invoice', 'packing_list', 'shipment', 'purchase_order', 'grn', 'work_order', 'job_work']) {
      const prefix = { quotation: 'QT', proforma_invoice: 'PI', sales_order: 'SO', commercial_invoice: 'EXP', packing_list: 'PL', shipment: 'SHP', purchase_order: 'PO', grn: 'GRN', work_order: 'WO', job_work: 'JW' }[doc_type]!;
      await make('number_series', { legal_entity_id: entityId, doc_type, fy: '2026-27', prefix: doc_type === 'shipment' ? 'SHP-' : `${prefix}/GJ/26-27/`, padding: 3, next_value: 1 });
    }

    const countryId = await idOf('country', 'code', s.buyerCountry);
    const buyerId = await make('buyer', {
      legal_name: s.buyerName, country_id: countryId, city: 'Dubai', address: 'Al Quoz Industrial Area 3, Dubai, UAE (sample)',
      website: 'https://example.com', default_currency_id: await idOf('currency', 'code', 'USD'),
      default_incoterm_id: await idOf('term', 'code', 'CIF'), payment_terms: '30% advance TT, 70% CAD', credit_limit: '50000.00',
      risk_rating: 'Low', screening_status: 'Not screened', doc_requirements: 'Invoice must show 8-digit HS and buyer PO number', tags: ['tiles', 'gcc'],
    });
    await make('buyer_address', { buyer_id: buyerId, kind: 'consignee', name: s.buyerName, address: 'Warehouse 12, Jebel Ali Free Zone, Dubai (sample)', country_id: countryId, is_default: true });
    await make('contact', { buyer_id: buyerId, name: 'Purchasing Manager (sample)', email: `buyer@${s.emailDomain}`, phone: '+971 4 000 0000', whatsapp_opt_in: false, timezone: 'Asia/Dubai' });
    for (const [kind, legal_name] of [['cha', 'Sample CHA Services'], ['forwarder', 'Sample Freight Forwarders'], ['transporter', 'Sample Roadways'], ['supplier', 'Sample Packaging Supplies']] as const) {
      await make('party', { kind, legal_name, state_code: '24', email: `${kind}@${s.emailDomain}`, rating: 'Unrated' });
    }
    const productId = await make('product', {
      sku: 'TILE-PGVT-6060', name: 'Glazed porcelain vitrified floor tile 600×600 mm',
      export_description: 'Glazed porcelain vitrified floor tiles, 600 x 600 mm, 4 pcs per box (1.44 m²)',
      hs_code_id: await idOf('hs_code', 'code', '69072100'), base_uom_id: await idOf('uom', 'code', 'BOX'), uqc: 'SQM', uqc_per_base: '1.440000',
      net_wt: '13.500000', gross_wt: '14.000000', length_cm: '62.00', width_cm: '62.00', height_cm: '5.00',
      batch_tracked: true, expiry_tracked: false, scomet_flag: false,
    });
    await make('pack_config', {
      product_id: productId, level: 'outer', package_type: 'box', units_per_pack: '1.000000',
      net_wt: '13.500000', tare_wt: '0.500000', gross_wt: '14.000000', length_cm: '62.00', width_cm: '62.00', height_cm: '5.00',
    });
    return { entityId, buyerId, productId };
  });
  return { tenantId, ownerId, salesId, ownerEmail, ...ids };
}

export const DEMO_TENANT: TenantSeed = {
  tenantName: 'Demo Ceramica', emailDomain: 'demo.jahaaz.local', ownerMfa: true,
  entity: { legal_name: 'Demo Ceramica Exports Pvt Ltd', pan: 'ABCDE1234F', iec: 'ABCDE1234F', state_code: '24', address: '8-A National Highway, Morbi, Gujarat 363642 (sample)' },
  buyerName: 'Gulf Demo Building Materials LLC', buyerCountry: 'AE',
};
export const TENANT_B: TenantSeed = {
  tenantName: 'Isolation Tenant B', emailDomain: 'tenant-b.jahaaz.local', ownerMfa: true,
  entity: { legal_name: 'Isolation B Exports Pvt Ltd', pan: 'ZYXWV9876K', iec: 'ZYXWV9876K', state_code: '27', address: 'Sample address, Mumbai (sample)' },
  buyerName: 'Tenant B Secret Buyer GmbH', buyerCountry: 'DE',
};

// [legal_name, trade_name, country, city, currency, incoterm, payment, credit, risk, screening, docs, tags, contact, designation, phone, tz]
const DEMO_BUYERS: [string, string, string, string, string, string, string, string, string, string, string, string[], string, string, string, string][] = [
  ['Al Noor Ceramics Trading LLC', 'Al Noor Tiles', 'AE', 'Sharjah', 'AED', 'CIF', '30% advance TT, 70% against BL copy', '180000.00', 'Low', 'Clear', 'COO attested by Indian Chamber; invoice in English and Arabic', ['tiles', 'gcc', 'repeat'], 'Rashid Al Mansoori (sample)', 'Head of Procurement', '+971 6 000 0101', 'Asia/Dubai'],
  ['Riyadh Home Finishes Co.', 'RHF', 'SA', 'Riyadh', 'SAR', 'CFR', 'LC at 60 days sight', '250000.00', 'Low', 'Clear', 'SASO / SABER certificate before shipment; HS 8-digit on invoice', ['tiles', 'gcc', 'project'], 'Faisal Al Harbi (sample)', 'Purchase Director', '+966 11 000 0202', 'Asia/Riyadh'],
  ['Hanseatic Stone & Tile GmbH', 'HST', 'DE', 'Hamburg', 'EUR', 'FOB', '100% CAD at sight', '95000.00', 'Low', 'Clear', 'EUR.1 not required; REX statement on invoice', ['tiles', 'eu', 'premium'], 'Katrin Vogel (sample)', 'Category Buyer', '+49 40 000 0303', 'Europe/Berlin'],
  ['Brightline Building Supply Inc.', 'Brightline', 'US', 'Houston', 'USD', 'CIF', 'Net 45 after arrival', '320000.00', 'Medium', 'Clear', 'ISF 10+2 data 72h before loading; Prop 65 label on cartons', ['tiles', 'usa', 'distributor'], 'Megan Carter (sample)', 'VP Sourcing', '+1 713 000 0404', 'America/Chicago'],
  ['Thames Interiors Ltd', 'Thames Tile Co.', 'GB', 'London', 'GBP', 'DAP', '50% advance, 50% before dispatch', '60000.00', 'Low', 'Clear', 'UKCA marking file; packing list per pallet', ['tiles', 'uk', 'retail'], 'Oliver Bennett (sample)', 'Buying Manager', '+44 20 0000 0505', 'Europe/London'],
  ['Marina Bay Surfaces Pte Ltd', 'MB Surfaces', 'SG', 'Singapore', 'SGD', 'CIF', '30% advance TT, 70% CAD', '75000.00', 'Low', 'Review', 'Fumigation certificate for wooden pallets', ['tiles', 'asean'], 'Wei Ling Tan (sample)', 'Operations Lead', '+65 6000 0606', 'Asia/Singapore'],
  ['Nairobi Build Mart Ltd', 'BuildMart', 'KE', 'Nairobi', 'USD', 'CFR', '100% advance TT', '40000.00', 'Medium', 'Not screened', 'PVoC certificate (KEBS) mandatory; ECTN before loading', ['tiles', 'africa', 'new'], 'James Mwangi (sample)', 'Managing Director', '+254 20 000 0707', 'Africa/Nairobi'],
  ['Lagos Prime Imports Ltd', 'Prime Imports', 'NG', 'Lagos', 'USD', 'FOB', '100% advance TT only', '25000.00', 'High', 'Review', 'Form M and SONCAP certificate; CRIA inspection', ['tiles', 'africa', 'watch'], 'Chinedu Okafor (sample)', 'Import Manager', '+234 1 000 0808', 'Africa/Lagos'],
  ['Doha Elite Contracting WLL', 'Elite Projects', 'QA', 'Doha', 'USD', 'CIF', 'LC at 90 days, confirmed', '410000.00', 'Low', 'Clear', 'Consularised invoice and COO; project name on all docs', ['tiles', 'gcc', 'project', 'key-account'], 'Hamad Al Thani (sample)', 'Procurement Head', '+974 4000 0909', 'Asia/Qatar'],
  ['Sydney Tile Gallery Pty Ltd', 'Tile Gallery', 'AU', 'Sydney', 'AUD', 'FOB', '20% advance, 80% CAD', '85000.00', 'Medium', 'Not screened', 'Packing declaration and treatment certificate (DAFF)', ['tiles', 'anz', 'retail'], 'Chloe Harris (sample)', 'Product Manager', '+61 2 0000 1010', 'Australia/Sydney'],
];

/** Fills the demo workspace's buyer list. Idempotent: skips buyers that already exist by legal name. */
export async function seedDemoBuyers(ownerEmail: string) {
  const { membership } = await import('../db/schema');
  const [owner] = await sysDb().select().from(user).where(eq(user.email, ownerEmail));
  if (!owner) return 0;
  const [m] = await sysDb().select().from(membership).where(eq(membership.user_id, owner.id));
  if (!m) return 0;
  return runInTenant({ ...systemCtx(m.tenant_id, 'seed'), actorType: 'user', userId: owner.id }, async () => {
    const { db } = await import('../core/context');
    const t = tableOf('buyer');
    let added = 0;
    for (const [legal_name, trade_name, cc, city, cur, inco, payment_terms, credit_limit, risk_rating, screening_status, doc_requirements, tags, contact, designation, phone, timezone] of DEMO_BUYERS) {
      const [exists] = await db().select({ id: t.id }).from(t).where(eq(t.legal_name, legal_name)).limit(1);
      if (exists) continue;
      const country_id = await idOf('country', 'code', cc);
      const buyer_id = await make('buyer', {
        legal_name, trade_name, country_id, city, address: `${city} (sample address)`, website: `https://${trade_name.toLowerCase().replace(/[^a-z]/g, '')}.example.com`,
        tax_id: `${cc}-TAX-${String(added + 1).padStart(4, '0')} (sample)`, default_currency_id: await idOf('currency', 'code', cur),
        default_incoterm_id: await idOf('term', 'code', inco), payment_terms, credit_limit, risk_rating, screening_status, doc_requirements, tags,
      });
      await make('buyer_address', { buyer_id, kind: 'consignee', name: legal_name, address: `Main warehouse, ${city} (sample)`, country_id, is_default: true });
      await make('contact', { buyer_id, name: contact, designation, email: `purchase@${trade_name.toLowerCase().replace(/[^a-z]/g, '')}.example.com`, phone, whatsapp_opt_in: false, timezone });
      added++;
    }
    return added;
  });
}

async function main() {
  await ensureStorage();
  await seedReference();
  // Demo workspaces carry published passwords and a fixed TOTP secret: never in production.
  if (process.argv.includes('--reference-only') || (config.production && process.env.ALLOW_DEV_SECRETS !== 'true')) {
    console.log(JSON.stringify({ level: 'info', msg: 'reference data seeded; demo workspaces skipped' }));
    await closeDb();
    return;
  }
  const a = await seedTenant(DEMO_TENANT);
  const b = await seedTenant(TENANT_B);
  await seedDemoBuyers(`owner@${DEMO_TENANT.emailDomain}`);
  console.log(JSON.stringify({
    level: 'info', msg: 'seed complete', created: { demo: !!a, tenantB: !!b },
    login: { email: DEMO_TENANT.emailDomain && `owner@${DEMO_TENANT.emailDomain}`, password: DEMO.password, totpSecret: DEMO.ownerTotpSecret, salesUser: `sales@${DEMO_TENANT.emailDomain}` },
  }));
  await closeDb();
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

export { specOf };
