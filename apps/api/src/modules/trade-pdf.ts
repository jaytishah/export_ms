import { chromium } from 'playwright';
import { Dec, EXPORT_DOCUMENT_LABELS, formatAmount, packageRanges, type CommercialSnapshot, type ExportDocumentKind, type Issuer, type Milestone, type PurchaseOrderView, type TermsSnapshot, MILESTONE_KINDS, MILESTONE_TRIGGERS, type ExportDocumentSnapshot } from '@jahaaz/shared';

type DocumentLabel = { kind: ExportDocumentKind; number: string; revision: number };

const escapeHtml = (value: string | number) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const decimal = (value: string, scale: number, trim = false) => {
  const formatted = formatAmount(value, { scale, style: 'intl' });
  return trim && scale > 0 ? formatted.replace(/0+$/, '').replace(/\.$/, '') : formatted;
};

const styles = `
  * { box-sizing: border-box; }
  body { margin: 0; color: #17232d; font: 10pt/1.45 Arial, sans-serif; overflow-wrap: anywhere; }
  .identity { border-top: 3pt solid #175b5c; border-bottom: 0.6pt solid #d4dedf; padding: 15pt 0 11pt; margin-bottom: 15pt; }
  .identity__meta { color: #47585f; font-size: 9pt; margin-top: 2pt; }
  h1 { margin: 0; font-size: 23pt; line-height: 1.13; letter-spacing: -0.5pt; }
  h2 { margin: 0 0 7pt; font-size: 11pt; }
  p { margin: 0; }
  .label { color: #47585f; font-size: 8pt; font-weight: bold; }
  .sample { color: #79470a; background: #fff3d8; margin-top: 8pt; padding: 3pt 6pt; font-weight: bold; display: inline-block; }
  .parties { display: flex; gap: 10pt; margin-bottom: 12pt; break-inside: avoid; }
  .party { border: 0.6pt solid #d4dedf; background: #f4f8f8; padding: 9pt 10pt; min-width: 0; width: 50%; }
  .party strong { display: block; font-size: 11pt; margin: 2pt 0; }
  .address { white-space: pre-wrap; }
  .info { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7pt 12pt; margin: 0 0 13pt; break-inside: avoid; }
  .info p, .totals p { margin-top: 2pt; }
  .terms { margin: 0 0 14pt; break-inside: avoid; }
  table { border-collapse: collapse; table-layout: fixed; width: 100%; }
  thead { display: table-header-group; }
  tr, .closing { break-inside: avoid; }
  th { text-align: left; background: #195455; color: #fff; font-size: 8pt; line-height: 1.25; }
  th, td { padding: 6pt; vertical-align: top; border-bottom: 0.6pt solid #d4dedf; }
  td { font-size: 9pt; }
  tbody tr:nth-child(even) { background: #f4f8f8; }
  .summary-row:nth-child(even) { background: #fff; }
  .summary-row > td { padding: 12pt 0 0; border: none; font-size: 10pt; }
  .sub { display: block; color: #47585f; font-size: 8pt; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .invoice-total { border-bottom: 1.4pt solid #195455; margin: 0 0 15pt auto; min-width: 44%; max-width: 65%; padding: 5pt 0 7pt; text-align: right; break-inside: avoid; }
  .invoice-total strong { display: block; font-size: 16pt; }
  .declaration { border-left: 2pt solid #195455; padding: 4pt 8pt; margin: 0 0 12pt; font-size: 9pt; break-inside: avoid; }
  caption { caption-side: top; text-align: left; font-size: 11pt; font-weight: bold; padding-bottom: 7pt; break-after: avoid; }
  .clauses { margin: 0; padding-left: 16pt; font-size: 9pt; }
  .clauses li { margin-bottom: 5pt; break-inside: avoid; }
  .closing-block { margin-top: 15pt; align-items: flex-end; }
  .signature { width: 50%; margin-left: auto; text-align: right; }
  .sign-space { height: 34pt; }
  .packing { background: #f4f8f8; border: 0.6pt solid #d4dedf; padding: 10pt; break-inside: avoid; }
  .totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 7pt; }
  .totals p { font-weight: bold; font-variant-numeric: tabular-nums; }
`;

const longDate = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(`${iso}T00:00:00Z`));

function page(title: string, meta: string, isSample: boolean, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>${title} ${escapeHtml(meta)}</title><style>${styles}</style></head><body>
    <header class="identity"><h1>${title}</h1><p class="identity__meta">${escapeHtml(meta)}</p>
      ${isSample ? '<p class="sample">SAMPLE • Verify before go-live</p>' : ''}</header>${body}</body></html>`;
}

function parties(commercial: CommercialSnapshot, gstin?: string) {
  return `<section class="parties">
      <div class="party"><span class="label">Exporter</span><strong>${escapeHtml(commercial.exporter.name)}</strong>
        <p class="address">${escapeHtml(commercial.exporter.address)}</p><p>IEC ${escapeHtml(commercial.exporter.iec)}${gstin ? ` · GSTIN ${escapeHtml(gstin)}` : ''}</p></div>
      <div class="party"><span class="label">${gstin ? 'Consignee' : 'Buyer'}</span><strong>${escapeHtml(commercial.buyer.name)}</strong>
        <p class="address">${escapeHtml(commercial.buyer.address)}</p><p>${escapeHtml(commercial.buyer.country)}</p></div>
    </section>`;
}

export type OfferKind = 'quotation' | 'proforma_invoice';
export type OfferLabel = { kind: OfferKind; number: string; revision?: number; date: string };

/** Quotation or pro forma invoice: priced lines from an immutable quote revision, no packing. */
function offerHtml(commercial: CommercialSnapshot, offer: OfferLabel, issuer: Issuer, isSample: boolean) {
  const title = offer.kind === 'quotation' ? 'Quotation' : 'Pro forma invoice';
  const currency = escapeHtml(commercial.currency.code);
  const meta = [offer.number, offer.revision ? `Revision ${offer.revision}` : '', longDate(offer.date)].filter(Boolean).join(' · ');
  const rows = commercial.lines.map((line) => `<tr><td>${escapeHtml(line.description)}<span class="sub">${escapeHtml(line.sku)}</span></td>
    <td>${escapeHtml(line.hsCode)}</td><td class="num">${decimal(line.quantity, 6, true)}<span class="sub">${escapeHtml(line.unit)}</span></td>
    <td class="num">${decimal(line.unitPrice, 4, true)}</td><td class="num">${decimal(line.amount, commercial.currency.decimals)}</td></tr>`).join('');
  return page(title, meta, isSample, `${parties(commercial)}
    <section class="terms">
      <p><span class="label">Incoterm</span> ${escapeHtml(commercial.incoterm.code)} ${escapeHtml(commercial.namedPlace)}</p>
      <p><span class="label">Payment terms</span> ${escapeHtml(commercial.paymentTerms)}</p>
      ${offer.kind === 'quotation' ? `<p><span class="label">Valid until</span> ${escapeHtml(longDate(commercial.validUntil))}</p>` : ''}
    </section>
    <table><colgroup><col style="width:36%"><col style="width:13%"><col style="width:14%"><col style="width:18%"><col style="width:19%"></colgroup>
      <thead><tr><th>Product description</th><th>HS code</th><th class="num">Quantity</th><th class="num">Unit price<br>(${currency})</th><th class="num">Amount<br>(${currency})</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="invoice-total" style="margin-top:12pt"><span class="label">Total</span><strong>${currency} ${decimal(commercial.total, commercial.currency.decimals)}</strong></div>
    ${closing(commercial.exporter.name, issuer, offer.kind === 'proforma_invoice')}`);
}

/** Bank details for payment (PI and invoice) and the signature block (every document). */
function closing(exporter: string, issuer: Issuer, withBank: boolean) {
  const b = issuer.bank;
  const bank = withBank && b ? `<div class="party"><span class="label">Bank details for payment</span><strong>${escapeHtml(b.bankName)}</strong>
    ${b.branch ? `<p>Branch ${escapeHtml(b.branch)}</p>` : ''}<p>Account ${escapeHtml(b.accountNo)}</p>
    <p>${[b.ifsc && `IFSC ${b.ifsc}`, b.swift && `SWIFT ${b.swift}`, b.adCode && `AD code ${b.adCode}`].filter(Boolean).map((v) => escapeHtml(v as string)).join(' · ')}</p></div>` : '<div></div>';
  const person = issuer.signatory;
  return `<section class="parties closing-block">${bank}
    <div class="signature"><p>For <strong>${escapeHtml(exporter)}</strong></p><div class="sign-space"></div>
      <p>${person ? `${escapeHtml(person.name)}${person.designation ? `, ${escapeHtml(person.designation)}` : ''}` : ''}</p><p class="label">Authorised signatory</p></div>
  </section>`;
}

function declaration(tax: ExportDocumentSnapshot['tax']) {
  const inr = (value: string) => `INR ${formatAmount(value, { scale: 2, style: 'indian' })}`;
  return tax.treatment === 'lut'
    ? `<p class="declaration">Supply meant for export under LUT without payment of IGST. LUT ARN ${escapeHtml(tax.lutArn)} (FY ${escapeHtml(tax.lutFy)}).</p>`
    : `<p class="declaration">Supply meant for export on payment of IGST. Taxable value ${inr(tax.taxableInr)} at ${escapeHtml(tax.fxRate)} INR per unit; IGST ${escapeHtml(tax.ratePct)}% ${inr(tax.igstInr)}.</p>`;
}

function documentHtml(snapshot: ExportDocumentSnapshot, document: DocumentLabel, issuedOn: string, isSample: boolean, combined = false) {
  const { commercial, order, shipment, packing, tax } = snapshot;
  const invoice = document.kind === 'commercial_invoice';
  const title = combined ? 'Invoice-cum-packing list' : EXPORT_DOCUMENT_LABELS[document.kind];
  const currency = escapeHtml(commercial.currency.code);
  const packedLines = new Map(packing.map((line) => [line.lineId, line]));
  const ranges = new Map(packageRanges(packing).map((range) => [range.lineId, range]));
  const rowsFor = (asInvoice: boolean) => commercial.lines.map((line) => {
    const packed = packedLines.get(line.lineId);
    if (!packed) throw new Error('Every export document line must have packing data');
    const description = `${escapeHtml(line.description)}<span class="sub">${escapeHtml(line.sku)}</span>`;
    const quantity = `${decimal(line.quantity, 6, true)}<span class="sub">${escapeHtml(line.unit)}</span>`;
    return asInvoice ? `<tr><td>${description}</td><td>${escapeHtml(line.hsCode)}</td><td class="num">${quantity}</td>
      <td class="num">${decimal(line.unitPrice, 4, true)}</td><td class="num">${decimal(line.amount, commercial.currency.decimals)}</td></tr>`
      : `<tr><td>${description}</td><td class="num">${quantity}</td>
      <td class="num">${decimal(String(packed.packages), 0)}<span class="sub">${escapeHtml(packed.packageType)} ${ranges.get(line.lineId)!.from}–${ranges.get(line.lineId)!.to}</span></td>
      <td class="num">${decimal(packed.netKg, 6, true)}</td><td class="num">${decimal(packed.grossKg, 6, true)}</td>
      <td class="num">${decimal(packed.cbm, 6, true)}</td></tr>`;
  });
  const rows = rowsFor(invoice);
  const packingTable = combined ? `<div style="break-inside:avoid;margin-top:14pt"><table><caption>Packing details</caption><colgroup><col style="width:29%"><col style="width:12%"><col style="width:14%"><col style="width:15%"><col style="width:16%"><col style="width:14%"></colgroup>
      <thead><tr><th>Product description</th><th class="num">Quantity</th><th class="num">Packages</th><th class="num">Net<br>(kg)</th><th class="num">Gross<br>(kg)</th><th class="num">Volume<br>(m³)</th></tr></thead>
      <tbody>${rowsFor(false).join('')}</tbody></table></div>` : '';

  const summary = [
    ['Packages', decimal(Dec.sum(...packing.map((line) => line.packages)).toFixed(0), 0)],
    ['Net weight', `${decimal(Dec.sum(...packing.map((line) => line.netKg)).toFixed(6), 6, true)} kg`],
    ['Gross weight', `${decimal(Dec.sum(...packing.map((line) => line.grossKg)).toFixed(6), 6, true)} kg`],
    ['Volume', `${decimal(Dec.sum(...packing.map((line) => line.cbm)).toFixed(6), 6, true)} m³`],
  ];
  const columns = invoice
    ? '<col style="width:36%"><col style="width:13%"><col style="width:14%"><col style="width:18%"><col style="width:19%">'
    : '<col style="width:29%"><col style="width:12%"><col style="width:14%"><col style="width:15%"><col style="width:16%"><col style="width:14%">';
  const headings = invoice
    ? `<th>Product description</th><th>HS code</th><th class="num">Quantity</th><th class="num">Unit price<br>(${currency})</th><th class="num">Amount<br>(${currency})</th>`
    : '<th>Product description</th><th class="num">Quantity</th><th class="num">Packages</th><th class="num">Net<br>(kg)</th><th class="num">Gross<br>(kg)</th><th class="num">Volume<br>(m³)</th>';

  return page(title, `${document.number} · Revision ${document.revision} · ${longDate(issuedOn)}`, isSample, `
    ${parties(commercial, tax.gstin)}
    <section class="info">
      <div><span class="label">Sales order</span><p>${escapeHtml(order.number)}</p></div>
      <div><span class="label">Shipment</span><p>${escapeHtml(shipment.number)}</p></div>
      ${order.buyerPo ? `<div><span class="label">Buyer PO</span><p>${escapeHtml(order.buyerPo)}</p></div>` : ''}
      <div><span class="label">Port of loading</span><p>${escapeHtml(order.terms.loadingPort)}</p></div>
      <div><span class="label">Port of discharge</span><p>${escapeHtml(order.terms.dischargePort)}</p></div>
      <div><span class="label">Final destination</span><p>${escapeHtml(order.terms.finalDestination)}</p></div>
      <div><span class="label">Country of origin of goods</span><p>${escapeHtml(order.terms.countryOfOrigin)}</p></div>
      <div><span class="label">Country of final destination</span><p>${escapeHtml(commercial.buyer.country)}</p></div>
    </section>
    <section class="terms">
      <p><span class="label">Incoterm</span> ${escapeHtml(commercial.incoterm.code)} ${escapeHtml(commercial.namedPlace)}</p>
      ${shipment.marks ? `<p><span class="label">Marks &amp; Nos.</span> <span class="address">${escapeHtml(shipment.marks)}</span> · Nos. 1–${packageRanges(packing).at(-1)!.to}</p>` : ''}
      ${invoice ? `<p><span class="label">Payment terms</span> ${escapeHtml(commercial.paymentTerms)}</p>
      <p><span class="label">Shipment</span> Partial shipment ${order.terms.partialShipment ? 'allowed' : 'not allowed'} · Transhipment ${order.terms.transhipment ? 'allowed' : 'not allowed'} · Quantity tolerance ±${escapeHtml(order.terms.tolerancePct)}%${order.terms.latestShipment ? ` · Latest shipment ${escapeHtml(longDate(order.terms.latestShipment))}` : ''}</p>
      ${order.terms.inspection ? `<p><span class="label">Inspection</span> ${escapeHtml(order.terms.inspection)}</p>` : ''}` : ''}
    </section>
    <table><colgroup>${columns}</colgroup><thead><tr>${headings}</tr></thead>
      <tbody>${rows.slice(0, -1).join('')}</tbody>
      <tbody class="closing">${rows.at(-1)}<tr class="summary-row"><td colspan="${invoice ? 5 : 6}">
        ${invoice ? declaration(tax) : ''}
        ${invoice ? `<div class="invoice-total"><span class="label">Invoice total</span><strong>${currency} ${decimal(commercial.total, commercial.currency.decimals)}</strong></div>` : ''}
        <section class="packing"><h2>Packing totals</h2><div class="totals">
          ${summary.map(([label, value]) => `<div><span class="label">${label}</span><p>${value}</p></div>`).join('')}
        </div></section></td></tr></tbody>
    </table>
    ${packingTable}
    ${closing(commercial.exporter.name, snapshot.issuer, invoice)}`);
}

async function renderPdfs(pages: { html: string; footer: string }[]): Promise<Buffer[]> {
  if (pages.length === 0) return [];
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ javaScriptEnabled: false });
    await tab.route('**/*', (route) => route.abort());
    const files: Buffer[] = [];
    for (const { html, footer } of pages) {
      await tab.setContent(html);
      files.push(await tab.pdf({
        format: 'A4', printBackground: true, displayHeaderFooter: true,
        margin: { top: '14mm', right: '14mm', bottom: '17mm', left: '14mm' },
        headerTemplate: '<div></div>',
        footerTemplate: `<div style="width:100%;margin:0 14mm;color:#47585f;font:8pt Arial,sans-serif;display:flex;justify-content:space-between;align-items:flex-end;gap:12pt;">
          <span style="max-width:75%;overflow-wrap:anywhere;">${escapeHtml(footer)}</span>
          <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
      }));
    }
    return files;
  } finally {
    await browser.close();
  }
}

export function renderExportPdfs(snapshot: ExportDocumentSnapshot, documents: DocumentLabel[], issuedOn: string, isSample = false) {
  return renderPdfs(documents.map((document) => ({
    html: documentHtml(snapshot, document, issuedOn, isSample), footer: `${document.number} · Revision ${document.revision}`,
  })));
}

/** Invoice-cum-packing list: the issued commercial invoice revision re-laid out with packing details (same number and data). */
export async function renderCombinedPdf(snapshot: ExportDocumentSnapshot, document: DocumentLabel, issuedOn: string, isSample = false) {
  const [pdf] = await renderPdfs([{ html: documentHtml(snapshot, document, issuedOn, isSample, true), footer: `${document.number} · Revision ${document.revision}` }]);
  return pdf!;
}

export interface ContractData {
  number: string; buyerPo: string | null; quoteNumber: string; revision: number; commercial: CommercialSnapshot; terms: TermsSnapshot;
  milestones: (Milestone & { amount: string })[]; clauses: { name: string; text: string }[];
}

/** Sales contract: order, payment schedule, shipment terms and selected clauses, signed by both parties. */
function contractHtml(c: ContractData, issuer: Issuer, date: string, isSample: boolean) {
  const { commercial, terms } = c;
  const currency = escapeHtml(commercial.currency.code);
  const lines = commercial.lines.map((line) => `<tr><td>${escapeHtml(line.description)}<span class="sub">${escapeHtml(line.sku)}</span></td>
    <td>${escapeHtml(line.hsCode)}</td><td class="num">${decimal(line.quantity, 6, true)}<span class="sub">${escapeHtml(line.unit)}</span></td>
    <td class="num">${decimal(line.unitPrice, 4, true)}</td><td class="num">${decimal(line.amount, commercial.currency.decimals)}</td></tr>`).join('');
  const schedule = c.milestones.length ? `<table style="margin-top:12pt"><caption>Payment schedule</caption>
    <thead><tr><th>Milestone</th><th>Due</th><th class="num">Share</th><th class="num">Amount (${currency})</th></tr></thead><tbody>
    ${c.milestones.map((m) => `<tr><td>${escapeHtml(MILESTONE_KINDS[m.kind])}</td><td>${m.days ? `${m.days} days ` : 'On '}${escapeHtml(MILESTONE_TRIGGERS[m.trigger].replace('after ', m.days ? 'after ' : ''))}</td>
      <td class="num">${escapeHtml(m.pct)}%</td><td class="num">${decimal(m.amount, commercial.currency.decimals)}</td></tr>`).join('')}</tbody></table>` : '';
  const clauses = c.clauses.length ? `<section style="margin-top:14pt"><h2>Terms and conditions</h2><ol class="clauses">
    ${c.clauses.map((clause) => `<li><strong>${escapeHtml(clause.name)}.</strong> ${escapeHtml(clause.text)}</li>`).join('')}</ol></section>` : '';
  const person = issuer.signatory;
  return page('Sales contract', `${c.number} · Quotation ${c.quoteNumber} revision ${c.revision} · ${longDate(date)}`, isSample, `
    ${parties(commercial).replace('<span class="label">Exporter</span>', '<span class="label">Seller</span>')}
    <section class="info">
      ${c.buyerPo ? `<div><span class="label">Buyer PO</span><p>${escapeHtml(c.buyerPo)}</p></div>` : ''}
      <div><span class="label">Port of loading</span><p>${escapeHtml(terms.loadingPort)}</p></div>
      <div><span class="label">Port of discharge</span><p>${escapeHtml(terms.dischargePort)}</p></div>
      <div><span class="label">Final destination</span><p>${escapeHtml(terms.finalDestination)}</p></div>
      <div><span class="label">Country of origin</span><p>${escapeHtml(terms.countryOfOrigin)}</p></div>
    </section>
    <section class="terms">
      <p><span class="label">Incoterm</span> ${escapeHtml(commercial.incoterm.code)} ${escapeHtml(commercial.namedPlace)} (Incoterms® 2020)</p>
      <p><span class="label">Payment terms</span> ${escapeHtml(commercial.paymentTerms)}</p>
      <p><span class="label">Shipment</span> Partial shipment ${terms.partialShipment ? 'allowed' : 'not allowed'} · Transhipment ${terms.transhipment ? 'allowed' : 'not allowed'} · Quantity tolerance ±${escapeHtml(terms.tolerancePct)}%${terms.latestShipment ? ` · Latest shipment ${escapeHtml(longDate(terms.latestShipment))}` : ''}</p>
      ${terms.inspection ? `<p><span class="label">Inspection</span> ${escapeHtml(terms.inspection)}</p>` : ''}
    </section>
    <table><colgroup><col style="width:36%"><col style="width:13%"><col style="width:14%"><col style="width:18%"><col style="width:19%"></colgroup>
      <thead><tr><th>Product description</th><th>HS code</th><th class="num">Quantity</th><th class="num">Unit price<br>(${currency})</th><th class="num">Amount<br>(${currency})</th></tr></thead>
      <tbody>${lines}</tbody></table>
    <div class="invoice-total" style="margin-top:12pt"><span class="label">Contract value</span><strong>${currency} ${decimal(commercial.total, commercial.currency.decimals)}</strong></div>
    ${schedule}${clauses}
    <section class="parties closing-block">
      <div class="signature" style="margin-left:0;text-align:left"><p>For <strong>${escapeHtml(commercial.exporter.name)}</strong> (Seller)</p><div class="sign-space"></div>
        <p>${person ? `${escapeHtml(person.name)}${person.designation ? `, ${escapeHtml(person.designation)}` : ''}` : ''}</p><p class="label">Authorised signatory</p></div>
      <div class="signature"><p>For <strong>${escapeHtml(commercial.buyer.name)}</strong> (Buyer)</p><div class="sign-space"></div>
        <p>Name, title and date</p><p class="label">Authorised signatory</p></div>
    </section>`);
}

export async function renderContractPdf(c: ContractData, issuer: Issuer, date: string, isSample = false) {
  const [pdf] = await renderPdfs([{ html: contractHtml(c, issuer, date, isSample), footer: `${c.number} · Sales contract` }]);
  return pdf!;
}

/** Purchase order sent to a supplier: buyer and supplier, delivery point and date, priced lines with GST, totals. */
export async function renderPurchaseOrderPdf(
  po: PurchaseOrderView, addresses: { buyerAddress: string; iec: string; supplierAddress: string; deliveryAddress: string }, issuer: Issuer,
) {
  const inr = (value: string) => formatAmount(value, { scale: 2, style: 'indian' });
  const rows = po.lines.map((line) => `<tr><td>${escapeHtml(line.description)}<span class="sub">${escapeHtml(line.sku)}</span></td>
    <td class="num">${decimal(line.quantity, 6, true)}<span class="sub">${escapeHtml(line.unit)}</span></td>
    <td class="num">${decimal(line.unitPrice, 4, true)}</td><td class="num">${inr(line.taxable)}</td>
    <td class="num">${escapeHtml(line.gstPct)}%<span class="sub">${inr(line.gst)}</span></td><td class="num">${inr(line.total)}</td></tr>`).join('');
  const html = page('Purchase order', `${po.number} · ${longDate(po.createdAt.slice(0, 10))}`, false, `
    <section class="parties">
      <div class="party"><span class="label">Buyer</span><strong>${escapeHtml(po.entityName)}</strong>
        <p class="address">${escapeHtml(addresses.buyerAddress)}</p><p>IEC ${escapeHtml(addresses.iec)}</p></div>
      <div class="party"><span class="label">Supplier</span><strong>${escapeHtml(po.supplierName)}</strong>
        <p class="address">${escapeHtml(addresses.supplierAddress)}</p>${po.supplierGstin ? `<p>GSTIN ${escapeHtml(po.supplierGstin)}</p>` : ''}</div>
    </section>
    <section class="info">
      <div><span class="label">Deliver to</span><p>${escapeHtml(po.deliveryLocation)}</p><p class="sub">${escapeHtml(addresses.deliveryAddress)}</p></div>
      <div><span class="label">Delivery by</span><p>${escapeHtml(longDate(po.expectedDate))}</p></div>
      ${po.salesOrder ? `<div><span class="label">Against export order</span><p>${escapeHtml(po.salesOrder.number)}</p></div>` : ''}
    </section>
    <table><colgroup><col style="width:32%"><col style="width:13%"><col style="width:13%"><col style="width:14%"><col style="width:13%"><col style="width:15%"></colgroup>
      <thead><tr><th>Item</th><th class="num">Quantity</th><th class="num">Rate (INR)</th><th class="num">Taxable (INR)</th><th class="num">GST</th><th class="num">Total (INR)</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="invoice-total" style="margin-top:12pt"><span class="label">Taxable INR ${inr(po.taxable)} · GST INR ${inr(po.gst)}</span><strong>INR ${inr(po.total)}</strong></div>
    ${po.terms ? `<section class="terms"><p><span class="label">Terms</span> <span class="address">${escapeHtml(po.terms)}</span></p></section>` : ''}
    ${closing(po.entityName, { ...issuer, bank: null }, false)}`);
  const [pdf] = await renderPdfs([{ html, footer: po.number }]);
  return pdf!;
}

export async function renderOfferPdf(commercial: CommercialSnapshot, offer: OfferLabel, issuer: Issuer, isSample = false) {
  const [pdf] = await renderPdfs([{ html: offerHtml(commercial, offer, issuer, isSample), footer: offer.revision ? `${offer.number} · Revision ${offer.revision}` : offer.number }]);
  return pdf!;
}
