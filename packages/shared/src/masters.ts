import { z } from 'zod';
import { decimalStr } from './money';

/**
 * Master registry: one spec per master drives the DB table (api), validation (api + web),
 * forms and lists (web), imports and search. Field key = DB column name.
 */
export type FieldType =
  | 'text' | 'textarea' | 'email' | 'url' | 'phone'
  | 'int' | 'decimal' | 'date' | 'bool' | 'select' | 'tags' | 'ref' | 'json';

export interface Field {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: readonly string[];
  /** Target master kind (checked by the registry test). */
  ref?: string;
  scale?: number;
  /** Shown as a column in list views. */
  list?: boolean;
  /** Masked unless the user holds `bank.view_full`. */
  masked?: boolean;
  pattern?: { re: RegExp; msg: string };
  upper?: boolean;
  help?: string;
  default?: unknown;
}

export type MasterGroup = 'company' | 'buyers' | 'partners' | 'products' | 'reference';

export interface MasterSpec {
  kind: string;
  label: string;
  plural: string;
  group: MasterGroup;
  schema: 'core' | 'mdm';
  table: string;
  fields: Field[];
  /** Field used as the record title (search, refs, headers). */
  title: string;
  subtitle?: string;
  /** Unique key sets (tenant-scoped). The first one is the import match key. */
  unique?: string[][];
  /** Platform-provided rows (tenant_id NULL) readable by all tenants. */
  global?: boolean;
  /** Has owner_id; `own`-scoped roles see only their rows. */
  ownable?: boolean;
  /** Date fields that create expiry clocks. */
  expiry?: string;
}

const PAN = { re: /^[A-Z]{5}[0-9]{4}[A-Z]$/, msg: 'PAN format: ABCDE1234F' };
const GSTIN = { re: /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, msg: 'GSTIN format: 24ABCDE1234F1Z5' };
const FY = { re: /^\d{4}-\d{2}$/, msg: 'Financial year format: 2026-27' };
const DIM = (key: string, label: string): Field => ({ key, label, type: 'decimal', scale: 2 });
const WT = (key: string, label: string, required = false): Field => ({ key, label, type: 'decimal', scale: 6, required });

export const MASTERS = {
  legal_entity: {
    kind: 'legal_entity', label: 'Legal entity', plural: 'Legal entities', group: 'company',
    schema: 'core', table: 'legal_entity', title: 'legal_name', subtitle: 'iec', unique: [['iec']],
    fields: [
      { key: 'legal_name', label: 'Legal name', type: 'text', required: true, list: true },
      { key: 'pan', label: 'PAN', type: 'text', required: true, upper: true, pattern: PAN, list: true },
      { key: 'iec', label: 'IEC', type: 'text', required: true, upper: true, pattern: { re: /^[A-Z0-9]{10}$/, msg: 'IEC is 10 characters' }, list: true },
      { key: 'cin', label: 'CIN', type: 'text', upper: true },
      { key: 'address', label: 'Registered address', type: 'textarea' },
      { key: 'state_code', label: 'State code', type: 'text', pattern: { re: /^\d{2}$/, msg: 'Two-digit GST state code' } },
      { key: 'star_status', label: 'Status holder', type: 'select', options: ['None', 'One Star', 'Two Star', 'Three Star', 'Four Star', 'Five Star'], default: 'None' },
      { key: 'aeo_status', label: 'AEO status', type: 'select', options: ['None', 'AEO-T1', 'AEO-T2', 'AEO-T3', 'AEO-LO'], default: 'None' },
    ],
  },
  gst_registration: {
    kind: 'gst_registration', label: 'GST registration', plural: 'GST registrations', group: 'company',
    schema: 'core', table: 'gst_registration', title: 'gstin', unique: [['gstin']],
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true, list: true },
      { key: 'gstin', label: 'GSTIN', type: 'text', required: true, upper: true, pattern: GSTIN, list: true },
      { key: 'state_code', label: 'State code', type: 'text', required: true, pattern: { re: /^\d{2}$/, msg: 'Two-digit GST state code' }, list: true },
      { key: 'address', label: 'Address', type: 'textarea' },
      { key: 'is_primary', label: 'Primary', type: 'bool', list: true },
    ],
  },
  lut: {
    kind: 'lut', label: 'LUT', plural: 'LUTs', group: 'company',
    schema: 'core', table: 'lut', title: 'arn', subtitle: 'fy', unique: [['gst_registration_id', 'fy']], expiry: 'valid_to',
    fields: [
      { key: 'gst_registration_id', label: 'GST registration', type: 'ref', ref: 'gst_registration', required: true, list: true },
      { key: 'fy', label: 'Financial year', type: 'text', required: true, pattern: FY, list: true },
      { key: 'arn', label: 'ARN', type: 'text', required: true, upper: true, list: true },
      { key: 'valid_from', label: 'Valid from', type: 'date', required: true },
      { key: 'valid_to', label: 'Valid to', type: 'date', required: true, list: true },
    ],
  },
  exporter_licence: {
    kind: 'exporter_licence', label: 'Licence / registration', plural: 'Licences & registrations', group: 'company',
    schema: 'mdm', table: 'exporter_licence', title: 'number', subtitle: 'kind', unique: [['kind', 'number']], expiry: 'valid_to',
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true },
      { key: 'kind', label: 'Type', type: 'select', required: true, list: true, options: ['IEC', 'RCMC', 'AEO', 'FSSAI', 'APEDA', 'ISO', 'Spices Board', 'Other'] },
      { key: 'number', label: 'Number', type: 'text', required: true, list: true },
      { key: 'issuer', label: 'Issuer / EPC', type: 'text', list: true },
      { key: 'valid_from', label: 'Valid from', type: 'date' },
      { key: 'valid_to', label: 'Valid to', type: 'date', list: true },
      { key: 'annual_update_on', label: 'Last annual update', type: 'date', help: 'IEC: update it on the DGFT portal every year between 1 April and 30 June' },
    ],
  },
  bank_account: {
    kind: 'bank_account', label: 'Bank account', plural: 'Bank accounts', group: 'company',
    schema: 'mdm', table: 'bank_account', title: 'bank_name', subtitle: 'account_no', unique: [['account_no', 'ifsc']],
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true },
      { key: 'bank_name', label: 'Bank', type: 'text', required: true, list: true },
      { key: 'branch', label: 'Branch', type: 'text', list: true },
      { key: 'account_no', label: 'Account number', type: 'text', required: true, masked: true, list: true },
      { key: 'ifsc', label: 'IFSC', type: 'text', upper: true, pattern: { re: /^[A-Z]{4}0[A-Z0-9]{6}$/, msg: 'IFSC format: HDFC0001234' } },
      { key: 'swift', label: 'SWIFT', type: 'text', upper: true, pattern: { re: /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/, msg: '8 or 11 character SWIFT code' } },
      { key: 'ad_code', label: 'AD code', type: 'text', list: true },
      { key: 'port_codes', label: 'Ports registered (AD code)', type: 'tags' },
      { key: 'currency_id', label: 'Account currency', type: 'ref', ref: 'currency' },
      { key: 'is_default', label: 'Default', type: 'bool' },
    ],
  },
  location: {
    kind: 'location', label: 'Location', plural: 'Locations', group: 'company',
    schema: 'mdm', table: 'location', title: 'name', subtitle: 'kind', unique: [['name']],
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'kind', label: 'Type', type: 'select', required: true, options: ['plant', 'warehouse', 'office', 'job_worker'], list: true },
      { key: 'address', label: 'Address', type: 'textarea' },
      { key: 'state_code', label: 'State code', type: 'text', list: true },
    ],
  },
  signatory: {
    kind: 'signatory', label: 'Signatory', plural: 'Signatories', group: 'company',
    schema: 'mdm', table: 'signatory', title: 'name', subtitle: 'designation',
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'designation', label: 'Designation', type: 'text', list: true },
      { key: 'email', label: 'Email', type: 'email', list: true },
      { key: 'phone', label: 'Phone', type: 'phone' },
    ],
  },
  number_series: {
    kind: 'number_series', label: 'Number series', plural: 'Number series', group: 'company',
    schema: 'core', table: 'number_series', title: 'doc_type', subtitle: 'prefix', unique: [['legal_entity_id', 'doc_type', 'fy']],
    fields: [
      { key: 'legal_entity_id', label: 'Legal entity', type: 'ref', ref: 'legal_entity', required: true, list: true },
      { key: 'doc_type', label: 'Document type', type: 'select', required: true, list: true,
        options: ['quotation', 'proforma_invoice', 'sales_order', 'commercial_invoice', 'packing_list', 'purchase_order', 'grn', 'shipment', 'work_order', 'job_work'] },
      { key: 'fy', label: 'Financial year', type: 'text', required: true, pattern: FY, list: true },
      { key: 'prefix', label: 'Prefix', type: 'text', required: true, list: true, help: 'e.g. EXP/GJ/26-27/' },
      { key: 'padding', label: 'Digits', type: 'int', required: true, default: 4 },
      { key: 'suffix', label: 'Suffix', type: 'text' },
      { key: 'next_value', label: 'Next number', type: 'int', required: true, default: 1, list: true },
    ],
  },
  pipeline_stage: {
    kind: 'pipeline_stage', label: 'Pipeline stage', plural: 'Pipeline stages', group: 'company',
    schema: 'core', table: 'pipeline_stage', title: 'name', subtitle: 'outcome', unique: [['name']],
    fields: [
      { key: 'name', label: 'Stage name', type: 'text', required: true, list: true },
      { key: 'sort_order', label: 'Order', type: 'int', required: true, list: true, help: 'Board columns run from low to high' },
      { key: 'probability_pct', label: 'Win probability (%)', type: 'int', required: true, list: true, default: 10 },
      { key: 'outcome', label: 'Outcome', type: 'select', required: true, options: ['open', 'won', 'lost'], default: 'open', list: true,
        help: 'Won needs an accepted quotation. Lost needs a reason.' },
    ],
  },
  buyer: {
    kind: 'buyer', label: 'Buyer', plural: 'Buyers', group: 'buyers',
    schema: 'mdm', table: 'buyer', title: 'legal_name', subtitle: 'city', unique: [['legal_name', 'country_id']], ownable: true,
    fields: [
      { key: 'legal_name', label: 'Legal name', type: 'text', required: true, list: true },
      { key: 'trade_name', label: 'Trading name', type: 'text' },
      { key: 'country_id', label: 'Country', type: 'ref', ref: 'country', required: true, list: true },
      { key: 'city', label: 'City', type: 'text', list: true },
      { key: 'address', label: 'Address', type: 'textarea' },
      { key: 'website', label: 'Website', type: 'url' },
      { key: 'tax_id', label: 'Tax ID (VAT/EIN/TRN)', type: 'text' },
      { key: 'default_currency_id', label: 'Default currency', type: 'ref', ref: 'currency' },
      { key: 'default_incoterm_id', label: 'Default Incoterm', type: 'ref', ref: 'term' },
      { key: 'payment_terms', label: 'Payment terms', type: 'text' },
      { key: 'credit_limit', label: 'Credit limit (buyer currency)', type: 'decimal', scale: 2 },
      { key: 'risk_rating', label: 'Risk rating', type: 'select', options: ['Low', 'Medium', 'High'], default: 'Medium', list: true },
      { key: 'screening_status', label: 'Sanctions screening', type: 'select', options: ['Not screened', 'Clear', 'Review', 'Blocked'], default: 'Not screened', list: true },
      { key: 'doc_requirements', label: 'Document requirements', type: 'textarea', help: 'e.g. COO legalised; invoice shows 8-digit HS and buyer PO' },
      { key: 'tags', label: 'Tags', type: 'tags' },
    ],
  },
  buyer_address: {
    kind: 'buyer_address', label: 'Buyer address', plural: 'Buyer addresses', group: 'buyers',
    schema: 'mdm', table: 'buyer_address', title: 'name', subtitle: 'kind',
    fields: [
      { key: 'buyer_id', label: 'Buyer', type: 'ref', ref: 'buyer', required: true, list: true },
      { key: 'kind', label: 'Type', type: 'select', required: true, options: ['bill_to', 'ship_to', 'consignee', 'notify'], list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'address', label: 'Address', type: 'textarea', required: true },
      { key: 'country_id', label: 'Country', type: 'ref', ref: 'country', list: true },
      { key: 'is_default', label: 'Default', type: 'bool' },
    ],
  },
  contact: {
    kind: 'contact', label: 'Contact', plural: 'Contacts', group: 'buyers',
    schema: 'mdm', table: 'contact', title: 'name', subtitle: 'email',
    fields: [
      { key: 'buyer_id', label: 'Buyer', type: 'ref', ref: 'buyer', list: true },
      { key: 'party_id', label: 'Partner', type: 'ref', ref: 'party', list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'designation', label: 'Designation', type: 'text' },
      { key: 'email', label: 'Email', type: 'email', list: true },
      { key: 'phone', label: 'Phone', type: 'phone', list: true },
      { key: 'whatsapp', label: 'WhatsApp', type: 'phone' },
      { key: 'whatsapp_opt_in', label: 'WhatsApp opt-in recorded', type: 'bool' },
      { key: 'language', label: 'Language', type: 'text' },
      { key: 'timezone', label: 'Time zone', type: 'text', help: 'IANA name, e.g. Asia/Dubai' },
    ],
  },
  party: {
    kind: 'party', label: 'Partner', plural: 'Suppliers & partners', group: 'partners',
    schema: 'mdm', table: 'party', title: 'legal_name', subtitle: 'kind', unique: [['kind', 'legal_name']],
    fields: [
      { key: 'kind', label: 'Type', type: 'select', required: true, list: true,
        options: ['supplier', 'job_worker', 'cha', 'forwarder', 'transporter', 'shipping_line', 'insurer', 'lab', 'inspection_agency'] },
      { key: 'legal_name', label: 'Legal name', type: 'text', required: true, list: true },
      { key: 'gstin', label: 'GSTIN', type: 'text', upper: true, pattern: GSTIN, list: true },
      { key: 'pan', label: 'PAN', type: 'text', upper: true, pattern: PAN },
      { key: 'msme_udyam', label: 'MSME Udyam no.', type: 'text', upper: true },
      { key: 'state_code', label: 'State code', type: 'text' },
      { key: 'email', label: 'Email', type: 'email', list: true },
      { key: 'phone', label: 'Phone', type: 'phone' },
      { key: 'address', label: 'Address', type: 'textarea' },
      { key: 'bank_name', label: 'Bank', type: 'text' },
      { key: 'account_no', label: 'Account number', type: 'text', masked: true },
      { key: 'ifsc', label: 'IFSC', type: 'text', upper: true },
      { key: 'rating', label: 'Rating', type: 'select', options: ['A', 'B', 'C', 'Unrated'], default: 'Unrated', list: true },
    ],
  },
  product: {
    kind: 'product', label: 'Product', plural: 'Products', group: 'products',
    schema: 'mdm', table: 'product', title: 'name', subtitle: 'sku', unique: [['sku']],
    fields: [
      { key: 'sku', label: 'SKU', type: 'text', required: true, upper: true, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'export_description', label: 'Export description', type: 'textarea' },
      { key: 'hs_code_id', label: 'ITC-HS code', type: 'ref', ref: 'hs_code', required: true, list: true },
      { key: 'base_uom_id', label: 'Base unit', type: 'ref', ref: 'uom', required: true, list: true },
      { key: 'uqc', label: 'UQC (customs unit)', type: 'text', upper: true },
      { key: 'uqc_per_base', label: 'UQC per base unit', type: 'decimal', scale: 6, help: 'e.g. 1 box = 1.44 SQM' },
      WT('net_wt', 'Net weight per base unit (kg)'),
      WT('gross_wt', 'Gross weight per base unit (kg)'),
      DIM('length_cm', 'Length (cm)'), DIM('width_cm', 'Width (cm)'), DIM('height_cm', 'Height (cm)'),
      { key: 'batch_tracked', label: 'Batch tracked', type: 'bool' },
      { key: 'expiry_tracked', label: 'Expiry tracked', type: 'bool' },
      { key: 'scomet_flag', label: 'SCOMET item', type: 'bool', list: true },
      { key: 'reorder_level', label: 'Reorder level (base units)', type: 'decimal', scale: 6, help: 'Suggest a purchase when stock on hand plus open purchase orders falls below this' },
      { key: 'reorder_qty', label: 'Reorder quantity (base units)', type: 'decimal', scale: 6, help: 'Usual quantity to order; the suggestion never goes below it' },
    ],
  },
  pack_config: {
    kind: 'pack_config', label: 'Pack configuration', plural: 'Pack configurations', group: 'products',
    schema: 'mdm', table: 'pack_config', title: 'package_type', subtitle: 'level', unique: [['product_id', 'level', 'package_type']],
    fields: [
      { key: 'product_id', label: 'Product', type: 'ref', ref: 'product', required: true, list: true },
      { key: 'level', label: 'Level', type: 'select', required: true, options: ['inner', 'outer', 'pallet'], list: true },
      { key: 'package_type', label: 'Package type', type: 'select', required: true, options: ['box', 'carton', 'bag', 'drum', 'crate', 'pallet', 'roll', 'bundle'], list: true },
      { key: 'units_per_pack', label: 'Base units per pack', type: 'decimal', scale: 6, required: true, list: true },
      WT('net_wt', 'Net weight per pack (kg)', true),
      WT('tare_wt', 'Tare weight per pack (kg)', true),
      WT('gross_wt', 'Gross weight per pack (kg)', true),
      DIM('length_cm', 'Length (cm)'), DIM('width_cm', 'Width (cm)'), DIM('height_cm', 'Height (cm)'),
    ],
  },
  hs_code: {
    kind: 'hs_code', label: 'ITC-HS code', plural: 'ITC-HS codes', group: 'products',
    // One row per code per nomenclature edition, so HS 2022 and HS 2028 lines can coexist through a changeover.
    schema: 'mdm', table: 'hs_code', title: 'code', subtitle: 'description', unique: [['code', 'edition']], global: true,
    fields: [
      { key: 'code', label: 'ITC-HS (8 digit)', type: 'text', required: true, pattern: { re: /^\d{8}$/, msg: '8 digits' }, list: true },
      { key: 'description', label: 'Description', type: 'textarea', required: true, list: true },
      { key: 'edition', label: 'HS edition', type: 'select', options: ['HS2022', 'HS2028'], default: 'HS2022', required: true, list: true },
      { key: 'valid_from', label: 'Valid from', type: 'date' },
      { key: 'valid_to', label: 'Valid to', type: 'date', help: 'Set when a new HS edition or a Finance Act change retires this line' },
      { key: 'source_ref', label: 'Source notification', type: 'text', help: 'DGFT ITC(HS) schedule or CBIC notification this line follows' },
      { key: 'export_policy', label: 'Export policy', type: 'select', options: ['Free', 'Restricted', 'Prohibited', 'STE'], default: 'Free', list: true },
      { key: 'policy_conditions', label: 'Policy conditions', type: 'textarea' },
    ],
  },
  uom: {
    kind: 'uom', label: 'Unit', plural: 'Units', group: 'products',
    schema: 'mdm', table: 'uom', title: 'code', subtitle: 'name', unique: [['code']], global: true,
    fields: [
      { key: 'code', label: 'Code', type: 'text', required: true, upper: true, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'uqc', label: 'Customs UQC', type: 'text', upper: true, list: true },
    ],
  },
  country: {
    kind: 'country', label: 'Country', plural: 'Countries', group: 'reference',
    schema: 'mdm', table: 'country', title: 'name', subtitle: 'code', unique: [['code']], global: true,
    fields: [
      { key: 'code', label: 'ISO code', type: 'text', required: true, upper: true, pattern: { re: /^[A-Z]{2}$/, msg: 'Two-letter ISO code' }, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'risk_tier', label: 'Risk tier', type: 'select', options: ['Low', 'Medium', 'High', 'Embargoed'], default: 'Low', list: true },
    ],
  },
  port: {
    kind: 'port', label: 'Port', plural: 'Ports', group: 'reference',
    schema: 'mdm', table: 'port', title: 'name', subtitle: 'unlocode', unique: [['unlocode']], global: true,
    fields: [
      { key: 'unlocode', label: 'Port code (UN/LOCODE or customs)', type: 'text', required: true, upper: true, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'country_id', label: 'Country', type: 'ref', ref: 'country', required: true, list: true },
      { key: 'kind', label: 'Type', type: 'select', options: ['sea', 'air', 'icd', 'cfs', 'land'], default: 'sea', list: true },
    ],
  },
  currency: {
    kind: 'currency', label: 'Currency', plural: 'Currencies', group: 'reference',
    schema: 'mdm', table: 'currency', title: 'code', subtitle: 'name', unique: [['code']], global: true,
    fields: [
      { key: 'code', label: 'Code', type: 'text', required: true, upper: true, pattern: { re: /^[A-Z]{3}$/, msg: 'Three-letter code' }, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'minor_units', label: 'Decimal places', type: 'int', required: true, default: 2 },
    ],
  },
  fx_rate: {
    kind: 'fx_rate', label: 'Exchange rate', plural: 'Exchange rates', group: 'reference',
    schema: 'mdm', table: 'fx_rate', title: 'rate', subtitle: 'valid_on', unique: [['currency_id', 'rate_type', 'valid_on']], global: true,
    fields: [
      { key: 'currency_id', label: 'Currency', type: 'ref', ref: 'currency', required: true, list: true },
      { key: 'rate_type', label: 'Rate type', type: 'select', required: true, options: ['customs', 'bank', 'rbi_ref', 'forward', 'manual'], list: true },
      { key: 'rate', label: 'INR per unit', type: 'decimal', scale: 6, required: true, list: true },
      { key: 'valid_on', label: 'Valid from', type: 'date', required: true, list: true },
      { key: 'source', label: 'Source / notification', type: 'text' },
      { key: 'is_sample', label: 'Sample value (verify before go-live)', type: 'bool', list: true },
    ],
  },
  term: {
    kind: 'term', label: 'Term', plural: 'Terms', group: 'reference',
    schema: 'mdm', table: 'term', title: 'name', subtitle: 'code', unique: [['kind', 'code']], global: true,
    fields: [
      { key: 'kind', label: 'Type', type: 'select', required: true, options: ['incoterm', 'payment', 'shipment', 'clause'], list: true },
      { key: 'code', label: 'Code', type: 'text', required: true, upper: true, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      { key: 'printed_text', label: 'Printed text', type: 'textarea' },
    ],
  },
  container_type: {
    kind: 'container_type', label: 'Container type', plural: 'Container types', group: 'reference',
    schema: 'mdm', table: 'container_type', title: 'code', subtitle: 'name', unique: [['code']], global: true,
    fields: [
      { key: 'code', label: 'Code', type: 'text', required: true, upper: true, list: true },
      { key: 'name', label: 'Name', type: 'text', required: true, list: true },
      DIM('length_cm', 'Internal length (cm)'), DIM('width_cm', 'Internal width (cm)'), DIM('height_cm', 'Internal height (cm)'),
      { key: 'max_payload_kg', label: 'Max payload (kg)', type: 'decimal', scale: 2, list: true },
      { key: 'cbm', label: 'Capacity (m³)', type: 'decimal', scale: 3, list: true },
    ],
  },
  rule: {
    kind: 'rule', label: 'Regulatory rule', plural: 'Regulatory rules', group: 'reference',
    schema: 'core', table: 'rule', title: 'key', subtitle: 'kind', unique: [['kind', 'key', 'valid_from']], global: true,
    fields: [
      { key: 'kind', label: 'Kind', type: 'text', required: true, list: true, help: 'e.g. rodtep_rate, fema_realisation' },
      { key: 'key', label: 'Key', type: 'text', required: true, list: true, help: 'e.g. ITCHS:69072100' },
      { key: 'value', label: 'Value (JSON)', type: 'json', required: true },
      { key: 'valid_from', label: 'Valid from', type: 'date', required: true, list: true },
      { key: 'valid_to', label: 'Valid to', type: 'date', list: true },
      { key: 'jurisdiction', label: 'Jurisdiction', type: 'text', default: 'IN' },
      { key: 'source_ref', label: 'Source / notification', type: 'text' },
      { key: 'is_sample', label: 'Sample value (verify before go-live)', type: 'bool', default: true, list: true },
      { key: 'verified_by', label: 'Verified by', type: 'text' },
      { key: 'verified_at', label: 'Verified on', type: 'date' },
    ],
  },
} as const satisfies Record<string, MasterSpec>;

export type MasterKind = keyof typeof MASTERS;
export const MASTER_KINDS = Object.keys(MASTERS) as MasterKind[];
export const masterSpec = (kind: string): MasterSpec | undefined =>
  (MASTERS as Record<string, MasterSpec>)[kind];

export const GROUP_LABELS: Record<MasterGroup, string> = {
  company: 'Company setup',
  buyers: 'Buyers & contacts',
  partners: 'Suppliers & partners',
  products: 'Products & HS',
  reference: 'Reference data',
};

/** Child masters that point at `kind` through a ref field (for the Related tab). */
export function childRelations(kind: string): { kind: MasterKind; field: string }[] {
  const out: { kind: MasterKind; field: string }[] = [];
  for (const k of MASTER_KINDS) {
    for (const f of (MASTERS[k] as MasterSpec).fields) if (f.type === 'ref' && f.ref === kind) out.push({ kind: k, field: f.key });
  }
  return out;
}

const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);

function baseSchema(f: Field): z.ZodType {
  switch (f.type) {
    case 'text': case 'phone': {
      let s = z.string().trim().min(1).max(200);
      if (f.pattern) s = s.regex(f.pattern.re, f.pattern.msg);
      return f.upper ? z.preprocess((v) => (typeof v === 'string' ? v.toUpperCase() : v), s) : s;
    }
    case 'textarea': return z.string().trim().min(1).max(4000);
    case 'email': return z.email('Enter a valid email');
    case 'url': return z.url('Enter a full URL, e.g. https://example.com');
    case 'int': return z.coerce.number().int();
    case 'decimal': return decimalStr(f.scale ?? 4);
    case 'date': return z.iso.date('Use YYYY-MM-DD');
    case 'bool': return z.boolean();
    case 'select': return z.enum(f.options as unknown as [string, ...string[]]);
    case 'tags': return z.array(z.string().trim().min(1).max(100)).max(50);
    case 'ref': return z.uuid('Pick a record');
    case 'json': return z.record(z.string(), z.unknown());
  }
}

export function fieldSchema(f: Field): z.ZodType {
  const s = baseSchema(f);
  if (f.type === 'bool') return z.preprocess((v) => (v == null || v === '' ? false : v), s);
  if (f.type === 'tags') return z.preprocess((v) => (v == null || v === '' ? [] : v), s);
  return f.required
    ? z.preprocess(blankToNull, z.any().refine((v) => v !== null, 'Required').pipe(s))
    : z.preprocess(blankToNull, s.nullable());
}

export interface CustomFieldDef {
  key: string;
  label: string;
  type: 'text' | 'decimal' | 'date' | 'bool' | 'select';
  options?: string[] | null;
  required?: boolean;
}

export function customSchema(defs: CustomFieldDef[]) {
  const shape: Record<string, z.ZodType> = {};
  for (const d of defs) shape[d.key] = fieldSchema({ ...d, options: d.options ?? undefined });
  return z.object(shape).strip();
}

/** Create schema: all spec fields + custom. Update schema: partial + version. */
export function recordSchema(spec: MasterSpec, mode: 'create' | 'update', customDefs: CustomFieldDef[] = []) {
  const shape: Record<string, z.ZodType> = {};
  for (const f of spec.fields) shape[f.key] = fieldSchema(f);
  const base = z.object({ ...shape, custom: customSchema(customDefs).optional() });
  if (mode === 'create') return base.strip();
  return base.partial().extend({ version: z.number().int().positive() }).strip();
}

/** Default values for a new record form. */
export function defaults(spec: MasterSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of spec.fields) out[f.key] = f.default ?? (f.type === 'bool' ? false : f.type === 'tags' ? [] : '');
  return out;
}
