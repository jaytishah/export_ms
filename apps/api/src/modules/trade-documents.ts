import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { addMonths, checkExportDocuments, ExportDocumentSnapshotSchema, igstAmounts, packingChanges, type ExportDocumentKind, type PackingLine, type Issuer, type TaxSnapshot } from '@jahaaz/shared';
import { resolveRule, upsertExpiryClock } from '../core/clocks';
import { ctx, db, runInTenant, systemCtx } from '../core/context';
import { conflict, notFound } from '../core/errors';
import { nextNumber } from '../core/numbering';
import { emit } from '../core/platform';
import { fyOf, sha256, uuidv7 } from '../core/util';
import { bank_account, documentRevision, gst_registration, jobRun, lut, quoteRevision, revisionPdf, shipment, shipmentMilestone, signatory, tenant, tradeDocument } from '../db/schema';
import { enqueue, type BackgroundJob } from '../jobs/queues';
import { indiaDate, TradeService } from './trade';
import { renderCombinedPdf, renderContractPdf, renderExportPdfs, renderOfferPdf } from './trade-pdf';

export const ISSUE_EXPORT_PDFS = 'documents.issue';
const KINDS: ExportDocumentKind[] = ['commercial_invoice', 'packing_list'];
const TEMPLATE_VERSION = 5; // 4: signatory and bank details. 5: shipping marks and package numbers.
 // 2: GSTIN and LUT/IGST declaration. 3: ports, destination, origin and shipment terms
const Issue = z.object({ expectedVersion: z.number().int().positive() });
const Payload = Issue.extend({ enquiryId: z.uuid(), runId: z.uuid(), userId: z.uuid() });

@Injectable()
export class TradeDocumentsService {
  constructor(private readonly sales: TradeService) {}

  async history(shipmentId: string | undefined, packing?: PackingLine[] | null) {
    const rows = shipmentId ? await db().select({
      id: documentRevision.id, kind: tradeDocument.kind, number: tradeDocument.number, revision: documentRevision.revision,
      sourceVersion: documentRevision.source_version, issuedAt: documentRevision.created_at,
      changes: documentRevision.changes, sha256: documentRevision.pdf_sha256,
    }).from(tradeDocument).innerJoin(documentRevision, eq(documentRevision.document_id, tradeDocument.id))
      .where(eq(tradeDocument.shipment_id, shipmentId)).orderBy(asc(tradeDocument.kind), desc(documentRevision.revision)) : [];
    const latest = rows.find((row) => row.kind === 'packing_list');
    const [previous] = latest && packing ? await db().select({ snapshot: documentRevision.snapshot }).from(documentRevision)
      .where(eq(documentRevision.id, latest.id)) : [];
    return {
      documents: rows.map((row) => ({ ...row, issuedAt: row.issuedAt.toISOString() })),
      pendingPackingChanges: previous && packing ? packingChanges(previous.snapshot.packing, packing) : [],
    };
  }

  async queue(enquiryId: string, input: unknown) {
    const { expectedVersion } = Issue.parse(input);
    await this.sales.enquiry(enquiryId, true);
    const quote = await this.sales.currentQuote(enquiryId);
    const shipping = quote ? (await this.sales.fulfilment(quote.head.id))?.shipment : undefined;
    if (!shipping?.packing) throw conflict('Save packing before issuing export documents');
    if (shipping.version !== expectedVersion) throw conflict('Packing changed. Review the latest version before issuing.');
    await this.prepare(enquiryId, expectedVersion, indiaDate());
    if (shipping.issue_job_id) {
      const [job] = await db().select({ status: jobRun.status }).from(jobRun).where(eq(jobRun.id, shipping.issue_job_id));
      if (job && ['queued', 'running', 'done'].includes(job.status)) return { runId: shipping.issue_job_id, status: job.status };
    }

    const c = ctx();
    const runId = uuidv7();
    await db().insert(jobRun).values({ id: runId, tenant_id: c.tenantId!, created_by: c.userId, kind: ISSUE_EXPORT_PDFS, total: KINDS.length });
    await db().update(shipment).set({ issue_job_id: runId }).where(eq(shipment.id, shipping.id));
    await enqueue(db(), 'jobs', ISSUE_EXPORT_PDFS, { tenantId: c.tenantId!, runId, userId: c.userId!, enquiryId, expectedVersion }, runId);
    return { runId, status: 'queued' };
  }

  async process(job: BackgroundJob) {
    const { runId, userId, enquiryId, expectedVersion } = Payload.parse(job.payload);
    const tenantId = job.tenant_id;
    await runInTenant({ ...systemCtx(tenantId, `pdf:${runId}`), actorType: 'user', userId }, async () => {
      await this.sales.enquiry(enquiryId, true);
      const [run] = await db().select({ status: jobRun.status }).from(jobRun).where(eq(jobRun.id, runId));
      if (!run || run.status === 'done' || run.status === 'superseded') return;
      const issuedOn = indiaDate();
      const prepared = await this.prepare(enquiryId, expectedVersion, issuedOn).catch((error: unknown) => {
        if (error instanceof Superseded) return null;
        throw error;
      });
      if (!prepared || prepared.shipping.issue_job_id !== runId) {
        await db().update(jobRun).set({ status: 'superseded', finished_at: new Date() }).where(eq(jobRun.id, runId));
        return;
      }
      const { shipping, snapshot } = prepared;
      const fy = fyOf(issuedOn);
      const drafts = [];
      for (const kind of KINDS) {
        const [existing] = await db().select().from(tradeDocument).where(and(eq(tradeDocument.shipment_id, shipping.id), eq(tradeDocument.kind, kind)));
        const [latest] = existing ? await db().select().from(documentRevision).where(eq(documentRevision.document_id, existing.id))
          .orderBy(desc(documentRevision.revision)).limit(1) : [];
        if (latest && latest.source_version === expectedVersion && latest.template_version === TEMPLATE_VERSION) continue;
        const identity = { tenant_id: tenantId, created_by: userId, updated_by: userId };
        const document = existing ?? {
          ...identity, id: uuidv7(), shipment_id: shipping.id, entity_id: shipping.entity_id,
          fy, kind, number: await nextNumber(shipping.entity_id, kind, fy),
        };
        if (!existing) await db().insert(tradeDocument).values(document);
        drafts.push({
          kind, number: document.number, revision: (latest?.revision ?? 0) + 1, documentId: document.id,
          changes: latest ? packingChanges(latest.snapshot.packing, snapshot.packing) : [],
        });
      }
      if (drafts.length) {
        const bytes = await renderExportPdfs(snapshot, drafts, issuedOn, await isSampleWorkspace(tenantId));
        const snapshotHash = sha256(JSON.stringify(snapshot));
        for (const [i, draft] of drafts.entries()) {
          const pdf = bytes[i]!;
          const id = uuidv7();
          await db().insert(documentRevision).values({
            id, tenant_id: tenantId, document_id: draft.documentId, revision: draft.revision, source_version: expectedVersion,
            template_version: TEMPLATE_VERSION, snapshot, changes: draft.changes, snapshot_hash: snapshotHash,
            pdf_sha256: sha256(pdf), created_by: userId, updated_by: userId,
          });
          await db().insert(revisionPdf).values({ id, tenant_id: tenantId, bytes: pdf });
          await emit({ type: 'doc.document.issued', aggregateType: 'doc.document', aggregateId: draft.documentId, payload: { revisionId: id, revision: draft.revision } });
        }
        const invoice = drafts.find((d) => d.kind === 'commercial_invoice' && d.revision === 1);
        if (invoice && snapshot.tax.treatment === 'lut') await this.startLutExportClock(shipping.id, invoice.number, issuedOn);
      }
      await db().update(jobRun).set({ status: 'done', progress: KINDS.length, error: null, finished_at: new Date() }).where(eq(jobRun.id, runId));
    });
  }

  /**
   * CGST Rule 96A: goods invoiced under LUT must leave India within the rule's months (3) of the invoice date, or IGST
   * is payable with interest. The clock runs from the first issue and closes at LEO or departure.
   */
  private async startLutExportClock(shipmentId: string, invoiceNumber: string, issuedOn: string) {
    const shipped = await db().select({ kind: shipmentMilestone.kind }).from(shipmentMilestone)
      .where(and(eq(shipmentMilestone.shipment_id, shipmentId), inArray(shipmentMilestone.kind, ['leo', 'departed'])));
    if (shipped.length) return;
    const rule = await resolveRule<{ months: number; pay_days: number }>('gst_lut_export', 'rule96a', issuedOn);
    const { months, pay_days } = rule?.value ?? { months: 3, pay_days: 15 };
    await upsertExpiryClock({
      subjectType: 'lgx.shipment.lut_export', subjectId: shipmentId, title: `${invoiceNumber}: export under LUT within ${months} months`,
      dueDate: addMonths(issuedOn, months), ownerId: ctx().userId ?? null, warnDays: [30, 7],
      nextAction: `Get the Let Export Order by this date, or pay IGST with interest within ${pay_days} days (CGST Rule 96A)`,
    });
  }

  /** Builds the issue snapshot (with GST treatment) and cross-checks invoice against packing list. */
  private async prepare(enquiryId: string, expectedVersion: number, issuedOn: string) {
    const quote = await this.sales.currentQuote(enquiryId);
    const chain = quote ? await this.sales.fulfilment(quote.head.id) : undefined;
    const shipping = chain?.shipment;
    if (!quote || !chain || !shipping || shipping.version !== expectedVersion) throw new Superseded();
    if (chain.proforma.quote_revision_id !== quote.current.id) throw conflict('An order amendment is pending. Record buyer acceptance of the revised quotation first.');
    if (!chain.order || !shipping.packing) throw conflict('Confirm the order and save packing before issuing documents');
    if (!chain.order.terms) throw conflict('Set the order terms (ports, destination and shipment conditions) before issuing documents');
    const snapshot = ExportDocumentSnapshotSchema.parse({
      commercial: quote.current.snapshot, quoteRevisionId: quote.current.id, packing: shipping.packing,
      order: { id: chain.order.id, number: chain.order.number, buyerPo: chain.order.buyer_po, terms: await this.sales.printedTerms(chain.order.terms) },
      shipment: { id: shipping.id, number: shipping.number, version: shipping.version, reason: shipping.packing_reason, marks: shipping.marks },
      tax: await this.tax(shipping.entity_id, quote.current.pricing, quote.current.snapshot.total, issuedOn),
      issuer: await issuerOf(shipping.entity_id),
    });
    const issues = checkExportDocuments(snapshot);
    if (issues.length) throw conflict(`Fix these before issuing: ${issues.join('; ')}`);
    return { shipping, snapshot };
  }

  private async tax(entityId: string, pricing: { taxTreatment?: 'lut' | 'igst'; igstPct?: string; fxRate: string }, total: string, issuedOn: string): Promise<TaxSnapshot> {
    const [gst] = await db().select({ id: gst_registration.id, gstin: gst_registration.gstin }).from(gst_registration)
      .where(and(eq(gst_registration.legal_entity_id, entityId), isNull(gst_registration.archived_at)))
      .orderBy(desc(gst_registration.is_primary)).limit(1);
    if (!gst) throw conflict('Add a GST registration for this exporter before issuing documents');
    if (pricing.taxTreatment === 'igst') {
      const ratePct = pricing.igstPct ?? '0';
      return { treatment: 'igst', gstin: gst.gstin, ratePct, fxRate: pricing.fxRate, ...igstAmounts(total, pricing.fxRate, ratePct) };
    }
    const [bond] = await db().select({ arn: lut.arn, fy: lut.fy }).from(lut).where(and(
      eq(lut.gst_registration_id, gst.id), isNull(lut.archived_at), lte(lut.valid_from, issuedOn), gte(lut.valid_to, issuedOn),
    )).limit(1);
    if (!bond) throw conflict(`No LUT is valid on ${issuedOn} for GSTIN ${gst.gstin}. Add the LUT, or quote with IGST.`);
    return { treatment: 'lut', gstin: gst.gstin, lutArn: bond.arn, lutFy: bond.fy };
  }

  /** Quotation (any revision) or pro forma invoice, rendered on demand from the immutable quote revision. */
  async offerPdf(enquiryId: string, kind: 'quotation' | 'proforma_invoice', revision?: number) {
    await this.sales.enquiry(enquiryId);
    const quote = await this.sales.currentQuote(enquiryId);
    if (!quote) throw notFound('Quotation');
    let number = quote.head.number;
    let revisionId: string;
    if (kind === 'proforma_invoice') {
      const chain = await this.sales.fulfilment(quote.head.id);
      if (!chain) throw notFound('Pro forma invoice');
      number = chain.proforma.number;
      revisionId = chain.proforma.quote_revision_id;
    } else {
      const [row] = await db().select({ id: quoteRevision.id }).from(quoteRevision)
        .where(and(eq(quoteRevision.quotation_id, quote.head.id), eq(quoteRevision.revision, revision ?? quote.head.revision)));
      if (!row) throw notFound('Quotation revision');
      revisionId = row.id;
    }
    const [source] = await db().select().from(quoteRevision).where(eq(quoteRevision.id, revisionId));
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(source!.created_at);
    const pdf = await renderOfferPdf(source!.snapshot, {
      kind, number, revision: kind === 'quotation' ? source!.revision : undefined, date,
    }, await issuerOf(quote.head.entity_id), await isSampleWorkspace(ctx().tenantId!));
    const suffix = kind === 'quotation' ? `-r${source!.revision}` : '';
    return { bytes: pdf, filename: `${number.replace(/[^a-z0-9_-]/gi, '-')}${suffix}.pdf` };
  }

  /** Sales contract for the order, rendered on demand from the order and the quotation revision it follows. */
  async contractPdf(enquiryId: string) {
    const { entityId, ...data } = await this.sales.contract(enquiryId);
    const bytes = await renderContractPdf(data, await issuerOf(entityId), indiaDate(), await isSampleWorkspace(ctx().tenantId!));
    return { bytes, filename: `${data.number.replace(/[^a-z0-9_-]/gi, '-')}-sales-contract.pdf` };
  }

  /** Invoice-cum-packing list for an issued commercial invoice revision, rendered from its frozen snapshot. */
  async combinedPdf(enquiryId: string, revisionId: string) {
    await this.sales.enquiry(enquiryId);
    const quote = await this.sales.currentQuote(enquiryId);
    const shipping = quote ? (await this.sales.fulfilment(quote.head.id))?.shipment : undefined;
    if (!shipping) throw notFound('PDF');
    const [row] = await db().select({
      snapshot: documentRevision.snapshot, number: tradeDocument.number, revision: documentRevision.revision, issuedAt: documentRevision.created_at,
    }).from(documentRevision).innerJoin(tradeDocument, eq(tradeDocument.id, documentRevision.document_id))
      .where(and(eq(documentRevision.id, revisionId), eq(tradeDocument.shipment_id, shipping.id), eq(tradeDocument.kind, 'commercial_invoice')));
    if (!row) throw notFound('PDF');
    const issuedOn = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(row.issuedAt);
    const bytes = await renderCombinedPdf(ExportDocumentSnapshotSchema.parse(row.snapshot), { kind: 'commercial_invoice', number: row.number, revision: row.revision },
      issuedOn, await isSampleWorkspace(ctx().tenantId!));
    return { bytes, filename: `${row.number.replace(/[^a-z0-9_-]/gi, '-')}-r${row.revision}-invoice-cum-packing-list.pdf` };
  }

  async pdf(enquiryId: string, revisionId: string) {
    await this.sales.enquiry(enquiryId);
    const quote = await this.sales.currentQuote(enquiryId);
    const shipping = quote ? (await this.sales.fulfilment(quote.head.id))?.shipment : undefined;
    if (!shipping) throw notFound('PDF');
    const [row] = await db().select({
      bytes: revisionPdf.bytes, number: tradeDocument.number, revision: documentRevision.revision,
    }).from(revisionPdf).innerJoin(documentRevision, eq(documentRevision.id, revisionPdf.id))
      .innerJoin(tradeDocument, eq(tradeDocument.id, documentRevision.document_id))
      .where(and(eq(revisionPdf.id, revisionId), eq(tradeDocument.shipment_id, shipping.id)));
    if (!row) throw notFound('PDF');
    return { bytes: row.bytes, filename: `${row.number.replace(/[^a-z0-9_-]/gi, '-')}-r${row.revision}.pdf` };
  }
}

class Superseded extends Error {}

async function isSampleWorkspace(tenantId: string) {
  const [workspace] = await db().select({ slug: tenant.slug }).from(tenant).where(eq(tenant.id, tenantId));
  return /^(demo-ceramica|isolation-tenant-b)-[a-z0-9_-]{4}$/.test(workspace?.slug ?? '');
}

/** First active signatory and the default (else first) active bank account of the exporting entity. */
export async function issuerOf(entityId: string): Promise<Issuer> {
  const [person] = await db().select({ name: signatory.name, designation: signatory.designation }).from(signatory)
    .where(and(eq(signatory.legal_entity_id, entityId), isNull(signatory.archived_at))).orderBy(asc(signatory.created_at)).limit(1);
  const [bank] = await db().select({
    bankName: bank_account.bank_name, branch: bank_account.branch, accountNo: bank_account.account_no,
    ifsc: bank_account.ifsc, swift: bank_account.swift, adCode: bank_account.ad_code,
  }).from(bank_account).where(and(eq(bank_account.legal_entity_id, entityId), isNull(bank_account.archived_at)))
    .orderBy(desc(bank_account.is_default), asc(bank_account.created_at)).limit(1);
  return {
    signatory: person ? { name: String(person.name), designation: (person.designation as string | null) ?? null } : null,
    bank: bank ? {
      bankName: String(bank.bankName), branch: (bank.branch as string | null) ?? null, accountNo: String(bank.accountNo),
      ifsc: (bank.ifsc as string | null) ?? null, swift: (bank.swift as string | null) ?? null, adCode: (bank.adCode as string | null) ?? null,
    } : null,
  };
}
