import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { Dec, addMonths, type QuoteDraft, type TradeWorkspace } from '@jahaaz/shared';
import { db, runInTenant, systemCtx } from '../src/core/context';
import { sha256 } from '../src/core/util';
import { closeDb, sysDb } from '../src/db/client';
import { clock, documentRevision, quoteRevision, revisionPdf } from '../src/db/schema';
import { processNextJob } from '../src/jobs/queues';
import { TradeDocumentsService } from '../src/modules/trade-documents';
import { A_OWNER, A_SALES, B_OWNER, getApp, login, tenantIdOf, userIdOf } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

async function masterId(agent: Agent, kind: string, search = ''): Promise<string> {
  const response = await agent.get(`/v1/masters/${kind}`).query({ q: search }).expect(200);
  expect(response.body.rows[0], `${kind} fixture`).toBeDefined();
  return response.body.rows[0].id;
}

async function prepare(agent: Agent, buyerId: string, title: string) {
  const [productId, entityId, currencyId, incotermId] = await Promise.all([
    masterId(agent, 'product', 'TILE-PGVT-6060'), masterId(agent, 'legal_entity'),
    masterId(agent, 'currency', 'USD'), masterId(agent, 'term', 'CIF'),
  ]);
  const created = await agent.post('/v1/sales/enquiries').send({
    title, buyerId, lines: [{ productId, quantity: '1000' }],
  }).expect(201);
  const path = `/v1/sales/enquiries/${created.body.id}/trade`;
  const read = async (): Promise<TradeWorkspace> => (await agent.get(path).expect(200)).body;
  const [{ lineId }] = (await read()).enquiry.lines;
  const draft: QuoteDraft = {
    expectedRevision: 0, entityId, currencyId, incotermId, namedPlace: 'Jebel Ali',
    paymentTerms: '30% advance TT, 70% CAD', validUntil: new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    fxRate: '80', fxBufferPct: '5', marginPct: '20', freightInr: '10000', insuranceInr: '2000', taxTreatment: 'lut',
    lines: [{ lineId, unitCostInr: '400' }],
  };
  return { id: created.body.id as string, path, read, draft };
}

async function download(agent: Agent, path: string, documentId: string): Promise<Buffer> {
  return fetchPdf(agent, `${path}/documents/${documentId}/pdf`);
}

async function fetchPdf(agent: Agent, url: string): Promise<Buffer> {
  const response = await agent.get(url).expect(200).expect('content-type', /application\/pdf/);
  const pdf = response.body as Buffer;
  expect(Buffer.isBuffer(pdf)).toBe(true);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  return pdf;
}

async function orderTerms(agent: Agent, version: number) {
  const [loadingPortId, dischargePortId] = await Promise.all([masterId(agent, 'port', 'Mundra'), masterId(agent, 'port', 'Jebel Ali')]);
  return { expectedVersion: version, loadingPortId, dischargePortId, finalDestination: 'Dubai, UAE', partialShipment: false, transhipment: true, tolerancePct: '5', clauseIds: [] as string[] };
}

async function setTerms(agent: Agent, path: string, read: () => Promise<TradeWorkspace>) {
  await agent.patch(`${path}/order/terms`).send(await orderTerms(agent, (await read()).order!.version)).expect(200);
}

/** Enquiry → approved, sent and accepted quote → PI → order (with terms) → default packing saved. */
async function toPacking(owner: Agent, buyerId: string, title: string, tax: Partial<QuoteDraft>) {
  const { id, path, read, draft } = await prepare(owner, buyerId, title);
  await owner.post(`${path}/quote`).send({ ...draft, ...tax }).expect(201);
  for (const action of ['approve', 'mark_sent'] as const) await owner.post(`${path}/quote/status`).send({ action, revision: 1 }).expect(201);
  await owner.post(`${path}/quote/status`).send({ action: 'accept', revision: 1, reference: 'Email' }).expect(201);
  await owner.post(`${path}/proforma`).send({}).expect(201);
  await owner.post(`${path}/order`).send({}).expect(201);
  await setTerms(owner, path, read);
  const shipment = (await read()).shipment!;
  await owner.patch(`${path}/packing`).send({ expectedVersion: shipment.version, lines: shipment.defaults }).expect(200);
  return { id, path, read, draft: { ...draft, ...tax }, version: (await read()).shipment!.version };
}

describe('Stage 2 sales to documents', () => {
  it('issues both documents from confirmed packing and keeps the original after reissue', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const { id, path, read, draft } = await prepare(owner, buyerId, 'Dubai tile order stage gate');
    const revise = { ...draft, expectedRevision: 1, lines: [{ ...draft.lines[0]!, unitCostInr: '410' }] };

    await owner.post(`${path}/quote`).send(draft).expect(201);
    expect((await read()).quote?.snapshot).toMatchObject({ total: '6776.30', lines: [{ quantity: '1000.000000', unitPrice: '6.7763' }] });
    await owner.post(`${path}/quote/status`).send({ action: 'mark_sent', revision: 1 }).expect(409);
    await owner.post(`${path}/quote`).send(revise).expect(201);
    await owner.post(`${path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(409);
    await owner.post(`${path}/quote/status`).send({ action: 'approve', revision: 2 }).expect(201);
    await owner.post(`${path}/quote/status`).send({ action: 'mark_sent', revision: 2 }).expect(201);
    const [expiry] = await sysDb().select().from(clock).where(eq(clock.subject_id, id));
    expect(expiry).toMatchObject({ status: 'running', next_action: 'Follow up on quotation' });
    await owner.post(`${path}/proforma`).send({}).expect(409);
    await owner.post(`${path}/quote/status`).send({ action: 'accept', revision: 2, reference: 'Buyer email approval' }).expect(201);
    const [closed] = await sysDb().select().from(clock).where(eq(clock.subject_id, id));
    expect(closed?.status).toBe('met');
    expect((await read()).quote?.history).toMatchObject([{ revision: 2, total: '6940.80' }, { revision: 1, total: '6776.30' }]);
    await owner.post(`${path}/proforma`).send({}).expect(201);
    await owner.post(`${path}/order`).send({ buyerPo: 'DUBAI-BOX-1000' }).expect(201);
    await setTerms(owner, path, read);
    expect((await owner.get(`/v1/sales/enquiries/${id}/deal`).expect(200)).body.deal).toMatchObject({ probabilityPct: 100, value: '6940.80', valueSource: 'quote' });
    const quoteR1 = await fetchPdf(owner, `${path}/quote/1/pdf`);
    expect(sha256(await fetchPdf(owner, `${path}/quote/2/pdf`))).not.toBe(sha256(quoteR1));
    await fetchPdf(owner, `${path}/proforma/pdf`);
    await owner.get(`${path}/quote/3/pdf`).expect(404);

    const before = await read();
    expect(before.proforma?.number).toMatch(/^PI\//);
    expect(before.order).toMatchObject({ number: expect.stringMatching(/^SO\//), buyerPo: 'DUBAI-BOX-1000' });
    expect(before.shipment?.defaults).toMatchObject([{ packages: 1000, netKg: '13500.000000', grossKg: '14000.000000', cbm: '19.220000' }]);
    await owner.patch(`${path}/packing`).send({ expectedVersion: before.shipment!.version, lines: before.shipment!.defaults }).expect(200);
    const packed = (await read()).shipment!;
    const issue = (version: number) => owner.post(`${path}/documents`).send({ expectedVersion: version });
    const handler = (await getApp()).get(TradeDocumentsService);
    const consume = () => processNextJob('jobs', (job) => handler.process(job));
    const requests = await Promise.all([issue(packed.version).expect(201), issue(packed.version).expect(201)]);
    expect(requests[0].body).toMatchObject({ runId: requests[1].body.runId, status: 'queued' });
    expect(await consume()).toBe(true);
    expect(await consume()).toBe(false);
    const issued = await read();
    expect(issued.documents.map(({ kind }) => kind).sort()).toEqual(['commercial_invoice', 'packing_list']);
    expect(issued.documents.every((document) => document.revision === 1 && document.sourceVersion === packed.version)).toBe(true);
    const packingListV1 = issued.documents.find(({ kind }) => kind === 'packing_list')!;
    const originalPdf = await download(owner, path, packingListV1.id);
    expect(sha256(originalPdf)).toBe(packingListV1.sha256);
    const invoice = issued.documents.find(({ kind }) => kind === 'commercial_invoice')!;
    expect(sha256(await download(owner, path, invoice.id))).toBe(invoice.sha256);
    const combined = await fetchPdf(owner, `${path}/documents/${invoice.id}/combined.pdf`);
    expect(sha256(combined)).not.toBe(invoice.sha256);
    await owner.get(`${path}/documents/${packingListV1.id}/combined.pdf`).expect(404);

    const update = { expectedVersion: packed.version, lines: [{ ...packed.packing![0], grossKg: '14125' }] };
    await owner.patch(`${path}/packing`).send(update).expect(400);
    await owner.patch(`${path}/packing`).send({ ...update, reason: 'Warehouse reweigh' }).expect(200);
    const reweighed = await read();
    expect(reweighed.shipment?.version).toBe(packed.version + 1);
    expect(reweighed.documents.every(({ sourceVersion }) => sourceVersion === packed.version)).toBe(true);
    await issue(packed.version).expect(409);
    await issue(reweighed.shipment!.version).expect(201);
    expect(await consume()).toBe(true);
    const reissued = await read();
    expect(reissued.documents).toHaveLength(4);
    const packingListV2 = reissued.documents.find(({ kind, revision }) => kind === 'packing_list' && revision === 2)!;
    expect(packingListV2).toMatchObject({
      number: packingListV1.number, sourceVersion: reweighed.shipment!.version,
      changes: [{ field: 'grossKg', before: '14000.000000', after: '14125.000000' }],
    });
    const revisedPdf = await download(owner, path, packingListV2.id);
    expect(sha256(revisedPdf)).toBe(packingListV2.sha256);
    expect(packingListV2.sha256).not.toBe(packingListV1.sha256);
    expect(await download(owner, path, packingListV1.id)).toEqual(originalPdf);

    const [stored] = await sysDb().select().from(documentRevision).where(eq(documentRevision.id, packingListV1.id));
    expect(stored?.snapshot).toMatchObject({
      commercial: { total: '6940.80' }, packing: [{ grossKg: '14000.000000' }],
      tax: { treatment: 'lut', lutArn: 'AD240000000000X', gstin: expect.stringMatching(/^24/) },
      issuer: { signatory: { name: 'Demo Owner', designation: 'Director' }, bank: { bankName: 'Sample Bank Ltd', accountNo: '000123456789', swift: 'SAMPINBB' } },
    });
    const context = { ...systemCtx(await tenantIdOf('Demo Ceramica')), userId: await userIdOf(A_OWNER) };
    await expect(runInTenant(context, () => db().update(quoteRevision).set({ revision: 99 }).where(eq(quoteRevision.id, stored!.snapshot.quoteRevisionId))))
      .rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(runInTenant(context, () => db().delete(documentRevision).where(eq(documentRevision.id, packingListV1.id))))
      .rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(runInTenant(context, () => db().update(revisionPdf).set({ bytes: Buffer.from('altered') }).where(eq(revisionPdf.id, packingListV1.id))))
      .rejects.toMatchObject({ cause: { code: '42501' } });

    const sales = await login(A_SALES);
    const otherTenant = await login(B_OWNER);
    for (const denied of [sales, otherTenant]) {
      await denied.get(path).expect(404);
      await denied.get(`${path}/documents/${packingListV1.id}/pdf`).expect(404);
      await denied.get(`${path}/quote/2/pdf`).expect(404);
      await denied.get(`${path}/proforma/pdf`).expect(404);
    }
  });

  it('lets a sales executive draft for a buyer they own and reserves approval for reviewers', async () => {
    const sales = await login(A_SALES);
    const countryId = await masterId(sales, 'country', 'United Arab Emirates');
    const buyer = await sales.post('/v1/masters/buyer').send({ legal_name: 'Assigned buying team', country_id: countryId }).expect(201);
    const { path, read, draft } = await prepare(sales, buyer.body.id, 'Assigned buyer quote');
    await sales.post(`${path}/quote`).send(draft).expect(201);
    await sales.post(`${path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(403);
    const owner = await login(A_OWNER);
    await owner.post(`${path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(201);
    expect((await read()).quote?.status).toBe('approved');
  });

  it('estimates RoDTEP and drawback on the quote from the effective-dated rates, flagging the RoDTEP sunset', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const { path, read, draft } = await prepare(owner, buyerId, 'Incentive estimate');
    await owner.post(`${path}/quote`).send({ ...draft, validUntil: '2027-01-20' }).expect(201);
    const { quote } = await read();
    const [line] = quote!.incentives.lines;
    // CIF: FOB = invoice × fx − freight and insurance (10000 + 2000 INR, one line).
    const fob = new Dec(quote!.snapshot.lines[0]!.amount).times('80').minus(12000).toFixed(2);
    expect(line).toMatchObject({ hsCode: '69072100', fobInr: fob });
    expect(line!.rodtep).toMatchObject({ ratePct: '1.00', validTo: '2026-12-31', isSample: true, endsBeforeValidity: true });
    expect(line!.rodtep!.amountInr).toBe(new Dec(fob).times('0.01').toFixed(2));
    expect(line!.drawback).toMatchObject({ ratePct: '1.20', endsBeforeValidity: false }); // DBK:6907 found via the 4-digit fallback
    expect(quote!.incentives.totals.rodtepInr).toBe(line!.rodtep!.amountInr);
  });

  it('starts the Rule 96A clock on a LUT invoice and closes it at LEO; IGST invoices get none', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const handler = (await getApp()).get(TradeDocumentsService);
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    const lutClock = async (shipmentId: string) => ((await owner.get('/v1/clocks').expect(200)).body as { subject_type: string; subject_id: string; due_at: string }[])
      .find((c) => c.subject_id === shipmentId && c.subject_type === 'lgx.shipment.lut_export');

    const lut = await toPacking(owner, buyerId, 'LUT export for Rule 96A', {});
    await owner.post(`${lut.path}/documents`).send({ expectedVersion: lut.version }).expect(201);
    expect(await processNextJob('jobs', (job) => handler.process(job))).toBe(true);
    const shipmentOf = async (read: () => Promise<TradeWorkspace>) =>
      ((await owner.get('/v1/shipments').query({ q: (await read()).order!.number }).expect(200)).body as { id: string }[])[0]!.id;
    const shipmentId = await shipmentOf(lut.read);
    const c = await lutClock(shipmentId);
    expect(new Date(new Date(c!.due_at).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)).toBe(addMonths(today, 3));
    await owner.post(`/v1/shipments/${shipmentId}/milestones`).send({ kind: 'leo', occurredOn: today }).expect(201);
    expect(await lutClock(shipmentId)).toBeUndefined();

    const igst = await toPacking(owner, buyerId, 'IGST export, no Rule 96A', { taxTreatment: 'igst', igstPct: '18' });
    await owner.post(`${igst.path}/documents`).send({ expectedVersion: igst.version }).expect(201);
    expect(await processNextJob('jobs', (job) => handler.process(job))).toBe(true);
    expect(await lutClock(await shipmentOf(igst.read))).toBeUndefined();
  });

  it('issues with IGST when quoted that way, and refuses LUT issue without a valid LUT', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const handler = (await getApp()).get(TradeDocumentsService);
    const missingRate = await prepare(owner, buyerId, 'IGST without rate');
    await owner.post(`${missingRate.path}/quote`).send({ ...missingRate.draft, taxTreatment: 'igst' }).expect(400);

    const igst = await toPacking(owner, buyerId, 'IGST paid export', { taxTreatment: 'igst', igstPct: '18' });
    await owner.post(`${igst.path}/documents`).send({ expectedVersion: igst.version }).expect(201);
    expect(await processNextJob('jobs', (job) => handler.process(job))).toBe(true);
    const invoice = (await igst.read()).documents.find(({ kind }) => kind === 'commercial_invoice')!;
    const [stored] = await sysDb().select().from(documentRevision).where(eq(documentRevision.id, invoice.id));
    expect(stored?.snapshot.tax).toEqual({
      treatment: 'igst', gstin: expect.stringMatching(/^24/), ratePct: '18', fxRate: '80', taxableInr: '542104.00', igstInr: '97578.72',
    });

    const lutId = await masterId(owner, 'lut', 'AD240000000000X');
    const lutOnly = await toPacking(owner, buyerId, 'LUT export without bond', {});
    await owner.post(`/v1/masters/lut/${lutId}/archive`).send({ reason: 'Test: lapsed LUT' }).expect(201);
    try {
      const refused = await owner.post(`${lutOnly.path}/documents`).send({ expectedVersion: lutOnly.version }).expect(409);
      expect(refused.body.message).toMatch(/No LUT is valid on .* for GSTIN/);
    } finally {
      await owner.post(`/v1/masters/lut/${lutId}/restore`).send({}).expect(201);
    }
  });

  it('amends an order through a revised, re-approved and buyer-accepted quote, and marks issued documents stale', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const handler = (await getApp()).get(TradeDocumentsService);
    const consume = () => processNextJob('jobs', (job) => handler.process(job));
    const order = await toPacking(owner, buyerId, 'Amended Dubai order', {});
    await owner.post(`${order.path}/documents`).send({ expectedVersion: order.version }).expect(201);
    expect(await consume()).toBe(true);

    const revised = { ...order.draft, expectedRevision: 1, marginPct: '25' };
    await owner.post(`${order.path}/quote`).send(revised).expect(400);
    await owner.post(`${order.path}/quote`).send({ ...revised, amendmentReason: 'Buyer agreed higher price for faster dispatch' }).expect(201);
    const pending = await order.read();
    expect(pending.quote).toMatchObject({ revision: 2, status: 'draft', orderRevision: 1 });
    expect(pending.quote?.history[0]).toMatchObject({ revision: 2, amendmentReason: 'Buyer agreed higher price for faster dispatch' });
    const refused = await owner.post(`${order.path}/documents`).send({ expectedVersion: pending.shipment!.version }).expect(409);
    expect(refused.body.message).toMatch(/amendment is pending/);

    for (const action of ['approve', 'mark_sent'] as const) await owner.post(`${order.path}/quote/status`).send({ action, revision: 2 }).expect(201);
    await owner.post(`${order.path}/quote/status`).send({ action: 'accept', revision: 2, reference: 'Buyer PO rev B' }).expect(201);
    const amended = await order.read();
    expect(amended.quote).toMatchObject({ status: 'accepted', orderRevision: 2 });
    expect(amended.shipment!.version).toBe(order.version + 1);
    expect(amended.documents.every(({ sourceVersion }) => sourceVersion < amended.shipment!.version)).toBe(true);
    expect((await owner.get(`${order.path}/proforma/pdf`).expect(200)).body.subarray(0, 5).toString()).toBe('%PDF-');

    await owner.post(`${order.path}/documents`).send({ expectedVersion: amended.shipment!.version }).expect(201);
    expect(await consume()).toBe(true);
    const invoice = (await order.read()).documents.find(({ kind, revision }) => kind === 'commercial_invoice' && revision === 2)!;
    const [stored] = await sysDb().select().from(documentRevision).where(eq(documentRevision.id, invoice.id));
    expect(Number(stored!.snapshot.commercial.total)).toBeGreaterThan(6776.30);
  });

  it('sets payment milestones on the order, prices them from the followed revision and starts a collection clock', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const order = await toPacking(owner, buyerId, 'Milestone order', {});
    const path = `${order.path}/order/milestones`;
    const before = (await order.read()).order!;
    expect(before.milestones).toEqual([]);
    const plan = [{ kind: 'advance', pct: '30', trigger: 'order', days: 7 }, { kind: 'cad', pct: '70', trigger: 'bl', days: 0 }];
    await owner.patch(path).send({ expectedVersion: before.version, milestones: [{ ...plan[0], pct: '40' }, plan[1]] }).expect(400);
    await owner.patch(path).send({ expectedVersion: before.version, milestones: plan }).expect(200);
    await owner.patch(path).send({ expectedVersion: before.version, milestones: plan }).expect(409);
    expect((await order.read()).order).toMatchObject({
      currency: 'USD', milestones: [{ kind: 'advance', amount: '2032.89' }, { kind: 'cad', amount: '4743.41' }],
    });
    const orderId = (await sysDb().select().from(clock).where(eq(clock.subject_type, 'ord.sales_order.payment')))
      .find((c) => c.title.includes('Advance (TT) USD 2032.89'));
    expect(orderId).toMatchObject({ status: 'running', next_action: 'Collect payment from the buyer' });

    const sales = await login(A_SALES);
    await sales.patch(path).send({ expectedVersion: before.version + 1, milestones: plan }).expect(404);
  });

  it('requires order terms before issue, keeps the loading port Indian, prints them and marks documents stale on change', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const { path, read, draft } = await prepare(owner, buyerId, 'Order terms export');
    await owner.post(`${path}/quote`).send(draft).expect(201);
    for (const action of ['approve', 'mark_sent'] as const) await owner.post(`${path}/quote/status`).send({ action, revision: 1 }).expect(201);
    await owner.post(`${path}/quote/status`).send({ action: 'accept', revision: 1, reference: 'Email' }).expect(201);
    await owner.post(`${path}/proforma`).send({}).expect(201);
    await owner.post(`${path}/order`).send({}).expect(201);
    const shipment = (await read()).shipment!;
    await owner.patch(`${path}/packing`).send({ expectedVersion: shipment.version, lines: shipment.defaults }).expect(200);
    const packed = await read();
    const refused = await owner.post(`${path}/documents`).send({ expectedVersion: packed.shipment!.version }).expect(409);
    expect(refused.body.message).toMatch(/order terms/);

    await owner.get(`${path}/order/contract.pdf`).expect(409);
    const terms = await orderTerms(owner, packed.order!.version);
    const clauses = (await owner.get('/v1/masters/term').query({ 'f.kind': 'clause' }).expect(200)).body.rows as { id: string; code: string }[];
    expect(clauses.map((c) => c.code)).toEqual(expect.arrayContaining(['LAW-ARB-IN', 'FORCE-MAJ', 'QUALITY-CLAIM']));
    await owner.patch(`${path}/order/terms`).send({ ...terms, clauseIds: [terms.loadingPortId] }).expect(400);
    terms.clauseIds = clauses.slice(0, 3).map((c) => c.id);
    await owner.patch(`${path}/order/terms`).send({ ...terms, loadingPortId: terms.dischargePortId }).expect(400);
    await owner.patch(`${path}/order/terms`).send({ ...terms, latestShipment: '2020-01-01' }).expect(400);
    await owner.patch(`${path}/order/terms`).send(terms).expect(200);
    const withTerms = await read();
    expect(withTerms.order?.printedTerms).toEqual({
      loadingPort: 'Mundra (INMUN1)', dischargePort: 'Jebel Ali (AEJEA)', finalDestination: 'Dubai, UAE', countryOfOrigin: 'India',
      latestShipment: null, partialShipment: false, transhipment: true, tolerancePct: '5', inspection: null,
    });
    expect(withTerms.shipment!.version).toBe(packed.shipment!.version + 1);
    const marks = ['GULF DEMO', 'JEBEL ALI', 'MADE IN INDIA'].join('\n');
    await owner.patch(`${path}/packing`).send({ expectedVersion: withTerms.shipment!.version, lines: withTerms.shipment!.packing, marks }).expect(200);
    const marked = await read();
    expect(marked.shipment).toMatchObject({ marks, version: withTerms.shipment!.version + 1 });

    const handler = (await getApp()).get(TradeDocumentsService);
    await owner.post(`${path}/documents`).send({ expectedVersion: marked.shipment!.version }).expect(201);
    expect(await processNextJob('jobs', (job) => handler.process(job))).toBe(true);
    const invoice = (await read()).documents.find(({ kind }) => kind === 'commercial_invoice')!;
    const [stored] = await sysDb().select().from(documentRevision).where(eq(documentRevision.id, invoice.id));
    expect(stored?.snapshot.order.terms).toMatchObject({ loadingPort: 'Mundra (INMUN1)', countryOfOrigin: 'India' });
    expect(stored?.snapshot.shipment.marks).toBe(marks);
    const contract = await fetchPdf(owner, `${path}/order/contract.pdf`);
    expect(contract.length).toBeGreaterThan(10_000);
    for (const other of [await login(A_SALES), await login(B_OWNER)]) await other.get(`${path}/order/contract.pdf`).expect(404);

    await owner.patch(`${path}/order/terms`).send({ ...terms, expectedVersion: withTerms.order!.version, inspection: 'SGS pre-shipment' }).expect(200);
    const changed = await read();
    expect(changed.documents.every(({ sourceVersion }) => sourceVersion < changed.shipment!.version)).toBe(true);
  });

  it('lists quotations and orders with document status, scoped to what the user may see', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const order = await toPacking(owner, buyerId, 'Register listing order', {});
    const workspace = await order.read();
    const orderRow = async () => (await owner.get('/v1/sales/orders').query({ q: workspace.order!.number }).expect(200)).body.rows[0];
    expect(await orderRow()).toMatchObject({
      enquiryId: order.id, buyerName: 'Gulf Demo Building Materials LLC', total: '6776.30', currency: 'USD',
      termsSet: true, milestones: 0, amendmentPending: false, documents: 'not_issued',
    });
    const handler = (await getApp()).get(TradeDocumentsService);
    await owner.post(`${order.path}/documents`).send({ expectedVersion: order.version }).expect(201);
    expect(await processNextJob('jobs', (job) => handler.process(job))).toBe(true);
    expect((await orderRow()).documents).toBe('current');
    await owner.patch(`${order.path}/order/terms`).send({ ...(await orderTerms(owner, (await order.read()).order!.version)), inspection: 'Buyer QC' }).expect(200);
    expect((await orderRow()).documents).toBe('stale');

    const overview = (await owner.get('/v1/sales/overview').expect(200)).body;
    expect(overview.orders.documentsStale).toBeGreaterThanOrEqual(1);
    expect(overview.orders.noPaymentPlan).toBeGreaterThanOrEqual(1);
    expect(overview.pipeline).toEqual(expect.arrayContaining([expect.objectContaining({ currency: 'USD' })]));
    expect(overview.quoteStatus.accepted).toBeGreaterThanOrEqual(1);
    expect(overview.stages.reduce((n: number, s: { deals: number }) => n + s.deals, 0)).toBeGreaterThanOrEqual(1);
    const scoped = (await (await login(A_SALES)).get('/v1/sales/overview').expect(200)).body;
    expect(scoped.orders.documentsStale).toBeLessThan(overview.orders.documentsStale);
    expect((await (await login(B_OWNER)).get('/v1/sales/overview').expect(200)).body.orders).toEqual({
      termsMissing: 0, noPaymentPlan: 0, documentsNotIssued: 0, documentsStale: 0, amendmentsPending: 0,
    });
    const vault = (await owner.get('/v1/sales/documents').query({ q: workspace.order!.number }).expect(200)).body;
    expect(vault.rows.map((r: { kind: string }) => r.kind).sort()).toEqual(['commercial_invoice', 'packing_list']);
    expect(vault.rows.every((r: { latest: boolean; current: boolean; enquiryId: string }) => r.latest && !r.current && r.enquiryId === order.id)).toBe(true);
    expect((await (await login(B_OWNER)).get('/v1/sales/documents').query({ q: workspace.order!.number }).expect(200)).body.total).toBe(0);
    const quotes = (await owner.get('/v1/sales/quotations').query({ q: 'Register listing order' }).expect(200)).body;
    expect(quotes).toMatchObject({ total: 1, rows: [{ enquiryId: order.id, revision: 1, status: 'accepted', total: '6776.30' }] });
    const byBuyer = (await owner.get('/v1/sales/orders').query({ buyerId, q: workspace.order!.number }).expect(200)).body;
    expect(byBuyer.total).toBe(1);
    const summary = (await owner.get(`/v1/sales/buyers/${buyerId}/summary`).expect(200)).body;
    expect(summary.orders).toBeGreaterThanOrEqual(1);
    expect(summary.enquiries).toBeGreaterThanOrEqual(summary.orders);
    expect(summary.orderValue).toEqual(expect.arrayContaining([expect.objectContaining({ currency: 'USD' })]));
    expect(summary.lastOrderAt).toBeTruthy();
    for (const other of [await login(A_SALES), await login(B_OWNER)]) {
      await other.get(`/v1/sales/buyers/${buyerId}/summary`).expect(404);
      expect((await other.get('/v1/sales/orders').query({ q: workspace.order!.number }).expect(200)).body.total).toBe(0);
      expect((await other.get('/v1/sales/quotations').query({ q: 'Register listing order' }).expect(200)).body.total).toBe(0);
    }
  });

  it('requires exception approval for quotes below the margin floor or above the value limit', async () => {
    const owner = await login(A_OWNER);
    const buyerId = await masterId(owner, 'buyer', 'Gulf Demo');
    const settings = (await owner.get('/v1/settings').expect(200)).body;
    const roles: { id: string; key: string | null }[] = (await owner.get('/v1/admin/roles').expect(200)).body;
    const members: { email: string; membershipId: string; roleIds: string[] }[] = (await owner.get('/v1/admin/users').expect(200)).body;
    const salesMember = members.find((m) => m.email === A_SALES)!;
    const manager = roles.find((r) => r.key === 'sales_manager')!;
    await owner.patch('/v1/settings').send({ version: settings.version, settings: { ...settings.settings, approvals: { marginFloorPct: '10', valueLimitInr: '' } } }).expect(200);
    await owner.patch(`/v1/admin/users/${salesMember.membershipId}`).send({ roleIds: [manager.id] }).expect(200);
    try {
      const { path, read, draft } = await prepare(owner, buyerId, 'Thin margin quote');
      await owner.post(`${path}/quote`).send({ ...draft, marginPct: '8' }).expect(201);
      expect((await read()).quote?.approvalExceptions).toEqual(['Margin 8% is below the 10% floor']);
      const managerAgent = await login(A_SALES);
      const refused = await managerAgent.post(`${path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(403);
      expect(refused.body.message).toMatch(/needs exception approval: Margin 8% is below the 10% floor/);
      await owner.post(`${path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(201);

      const healthy = await prepare(owner, buyerId, 'Healthy margin quote');
      await owner.post(`${healthy.path}/quote`).send(healthy.draft).expect(201);
      expect((await healthy.read()).quote?.approvalExceptions).toEqual([]);
      await managerAgent.post(`${healthy.path}/quote/status`).send({ action: 'approve', revision: 1 }).expect(201);
    } finally {
      await owner.patch(`/v1/admin/users/${salesMember.membershipId}`).send({ roleIds: salesMember.roleIds }).expect(200);
      const latest = (await owner.get('/v1/settings').expect(200)).body;
      await owner.patch('/v1/settings').send({ version: latest.version, settings: settings.settings }).expect(200);
    }
  });
});
