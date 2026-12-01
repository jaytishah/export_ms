import 'reflect-metadata';
import { authenticator } from 'otplib';
import request from 'supertest';
import { createApp } from '../app';
import { processNextJob } from '../jobs/queues';
import { TradeDocumentsService } from '../modules/trade-documents';
import { closeDb, sysDb } from '../db/client';
import { sql } from 'drizzle-orm';
import { iso6346CheckDigit } from '@jahaaz/shared';
import { DEMO } from './seed';

/** A valid ISO 6346 container number for a sample owner code and serial. */
const containerNo = (owner: string, serial: string) => `${owner}${serial}${iso6346CheckDigit(owner + serial)}`;

/**
 * Demo activity for the "Demo Ceramica" workspace: enquiries at every stage, quotes, orders, shipments at
 * every point of their journey, buyer payments, stock, a purchase order with a receipt and tasks. It drives
 * the real API in-process, so every record passes the same rules as one a user creates. Run after
 * `db:migrate` and `db:seed`. Idempotent: it stops if the demo enquiries already exist. All data is SAMPLE.
 */
const OWNER = 'owner@demo.jahaaz.local';
type Agent = ReturnType<typeof request.agent>;

const ist = (offsetDays = 0) => new Date(Date.now() + 5.5 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

async function ok<T = any>(p: Promise<request.Response>, what: string): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const r = await p;
  if (r.status >= 300) throw new Error(`demo seed: ${what} failed (${r.status}): ${JSON.stringify(r.body).slice(0, 400)}`);
  return r.body as T;
}

async function main() {
  const app = await createApp();
  await app.init();
  const a: Agent = request.agent(app.getHttpServer());
  await ok(a.post('/v1/auth/login').send({ email: OWNER, password: DEMO.password }), 'login');
  const me = await ok(a.get('/v1/auth/me'), 'me');
  if (me.mfa === 'verify') await ok(a.post('/v1/auth/mfa/verify').send({ code: authenticator.generate(DEMO.ownerTotpSecret) }), 'mfa');

  const existing = await ok(a.get('/v1/sales/enquiries').query({ q: 'Demo:' }), 'check');
  if ((existing.total ?? existing.rows?.length ?? 0) > 0) {
    const issued = await issueDemoDocuments(a, app.get(TradeDocumentsService));
    await seedDemoLeads(a);
    await assignDemoBuyers();
  await seedDemoCalendar(a);
    await seedDemoCalendar(a);
    await seedDemoQuality(a);
    await seedDemoJobWork(a);
    console.log(JSON.stringify({ level: 'info', msg: 'demo activity already present', documentsIssuedFor: issued }));
    await app.close(); await closeDb(); return;
  }

  const first = async (kind: string, q = '') => {
    const body = await ok(a.get(`/v1/masters/${kind}`).query({ q }), `find ${kind} ${q}`);
    if (!body.rows?.[0]) throw new Error(`demo seed: no ${kind} matching "${q}"`);
    return body.rows[0].id as string;
  };

  // --- Masters: more products, with reorder levels -------------------------------------------------
  const [hs, box, entityId, morbi, usd, eur, cif, fob, supplierId] = await Promise.all([
    first('hs_code', '69072100'), first('uom', 'BOX'), first('legal_entity'), first('location', 'Morbi'),
    first('currency', 'USD'), first('currency', 'EUR'), first('term', 'CIF'), first('term', 'FOB'), first('party', 'Sample Packaging'),
  ]);
  const product = async (sku: string, name: string, gross: string, reorder: [string, string] | null) => {
    const found = (await ok(a.get('/v1/masters/product').query({ q: sku }), 'product')).rows?.find((r: { sku: string }) => r.sku === sku);
    if (found) return found.id as string;
    return (await ok(a.post('/v1/masters/product').send({
      sku, name, export_description: name, hs_code_id: hs, base_uom_id: box, uqc: 'SQM', uqc_per_base: '1.440000',
      net_wt: String(Number(gross) - 0.5), gross_wt: gross, batch_tracked: true, expiry_tracked: false, scomet_flag: false,
      ...(reorder ? { reorder_level: reorder[0], reorder_qty: reorder[1] } : {}),
    }), `product ${sku}`)).id as string;
  };
  const gvt = await first('product', 'TILE-PGVT-6060');
  const slab = await product('TILE-SLAB-60120', 'Polished porcelain slab 600×1200 mm', '28.5', ['900', '1200']);
  const wall = await product('TILE-WALL-3060', 'Glossy ceramic wall tile 300×600 mm', '15.2', ['2500', '3000']);
  const deck = await product('TILE-OUT-6060R', 'Anti-skid outdoor porcelain 600×600×20 mm', '22.0', ['600', '800']);

  // --- Stock on hand -------------------------------------------------------------------------------
  for (const [productId, qty, batch] of [[gvt, '5200', 'LOT-2611-A'], [slab, '640', 'LOT-2611-B'], [wall, '4100', 'LOT-2610-C'], [deck, '380', 'LOT-2609-D']] as const) {
    await ok(a.post('/v1/inventory/adjustments').send({ productId, locationId: morbi, batch, quantity: qty, reason: 'Opening stock from physical count (demo)' }), 'stock');
  }

  // --- Enquiries through the sales workflow --------------------------------------------------------
  const buyer = (name: string) => first('buyer', name);
  const flow = async (o: {
    title: string; buyer: string; lines: [string, string, string][]; currency?: string; incoterm?: string; place: string;
    until: number; stop: 'enquiry' | 'draft' | 'sent' | 'order';
  }) => {
    const buyerId = await buyer(o.buyer);
    const { id } = await ok(a.post('/v1/sales/enquiries').send({ title: o.title, buyerId, lines: o.lines.map(([productId, quantity]) => ({ productId, quantity })) }), `enquiry ${o.title}`);
    if (o.stop === 'enquiry') return { id, order: null };
    const path = `/v1/sales/enquiries/${id}/trade`;
    const ws = await ok(a.get(path), 'workspace');
    await ok(a.post(`${path}/quote`).send({
      expectedRevision: 0, entityId, currencyId: o.currency ?? usd, incotermId: o.incoterm ?? cif, namedPlace: o.place,
      paymentTerms: '30% advance TT, 70% against BL copy', validUntil: ist(o.until), fxRate: o.currency === eur ? '91.20' : '84.10',
      fxBufferPct: '1', marginPct: '18', freightInr: '95000', insuranceInr: '6500', taxTreatment: 'lut',
      lines: ws.enquiry.lines.map((l: { lineId: string }, i: number) => ({ lineId: l.lineId, unitCostInr: o.lines[i]![2] })),
    }), `quote ${o.title}`);
    if (o.stop === 'draft') return { id, order: null };
    for (const action of ['approve', 'mark_sent'] as const) await ok(a.post(`${path}/quote/status`).send({ action, revision: 1 }), `${action} ${o.title}`);
    if (o.stop === 'sent') return { id, order: null };
    await ok(a.post(`${path}/quote/status`).send({ action: 'accept', revision: 1, reference: 'Buyer email confirmation' }), 'accept');
    await ok(a.post(`${path}/proforma`).send({}), 'proforma');
    await ok(a.post(`${path}/order`).send({ buyerPo: `PO-${Math.floor(1000 + Math.random() * 8999)}` }), 'order');
    const order = (await ok(a.get(path), 'order read')).order;
    return { id, order: order as { id: string; number: string } };
  };

  const deals = {
    alNoor: await flow({ title: 'Demo: Al Noor repeat order, GVT 600×600', buyer: 'Al Noor', lines: [[gvt, '1536', '410']], place: 'Jebel Ali', until: 20, stop: 'order' }),
    riyadh: await flow({ title: 'Demo: Riyadh showroom project, slabs', buyer: 'Riyadh Home', lines: [[slab, '720', '980'], [gvt, '800', '410']], place: 'Jeddah', until: 25, stop: 'order' }),
    doha: await flow({ title: 'Demo: Doha tower lobby, outdoor and slabs', buyer: 'Doha Elite', lines: [[deck, '900', '760'], [slab, '600', '980']], place: 'Hamad Port', until: 30, stop: 'order' }),
    houston: await flow({ title: 'Demo: Brightline Q1 stocking order', buyer: 'Brightline', lines: [[gvt, '3072', '400'], [wall, '1500', '290']], place: 'Houston', until: 30, stop: 'order' }),
    lagos: await flow({ title: 'Demo: Prime Imports wall tiles', buyer: 'Lagos Prime', lines: [[wall, '2600', '285']], incoterm: fob, place: 'Mundra', until: 15, stop: 'order' }),
    hamburg: await flow({ title: 'Demo: Hanseatic premium slab range', buyer: 'Hanseatic', lines: [[slab, '480', '1010']], currency: eur, incoterm: fob, place: 'Mundra', until: 21, stop: 'sent' }),
    sydney: await flow({ title: 'Demo: Tile Gallery outdoor range', buyer: 'Sydney Tile', lines: [[deck, '640', '770']], incoterm: fob, place: 'Mundra', until: 5, stop: 'sent' }),
    london: await flow({ title: 'Demo: Thames Interiors retail sample order', buyer: 'Thames', lines: [[wall, '400', '300']], place: 'Felixstowe', until: 14, stop: 'draft' }),
    singapore: await flow({ title: 'Demo: Marina Bay hotel refurbishment', buyer: 'Marina Bay', lines: [[gvt, '1200', '0']], place: 'Singapore', until: 0, stop: 'enquiry' }),
    nairobi: await flow({ title: 'Demo: BuildMart first enquiry', buyer: 'Nairobi', lines: [[wall, '1800', '0']], place: 'Mombasa', until: 0, stop: 'enquiry' }),
  };

  // Spread open enquiries across pipeline stages and give them a value, so the board and donuts have shape.
  for (const [deal, stageIndex, value] of [[deals.singapore, 1, '58000'], [deals.nairobi, 0, '24000']] as const) {
    const d = await ok(a.get(`/v1/sales/enquiries/${deal.id}/deal`), 'deal');
    const open = d.stages.filter((s: { outcome: string }) => s.outcome === 'open');
    await ok(a.patch(`/v1/sales/enquiries/${deal.id}/deal`).send({
      expectedVersion: d.deal.version, stageId: open[Math.min(stageIndex, open.length - 1)].id, estimateValue: value, estimateCurrencyId: usd,
      expectedClose: ist(45), nextStep: 'Send samples and price list', nextStepDue: ist(3),
    }), 'deal stage');
  }

  // --- Shipments at every point of the journey -----------------------------------------------------
  const shipmentOf = async (orderNumber: string) => (await ok(a.get('/v1/shipments').query({ q: orderNumber }), 'shipment'))[0] as { id: string; number: string };
  const book = async (orderNumber: string, b: Record<string, unknown>, milestones: [string, number][]) => {
    const s = await shipmentOf(orderNumber);
    await ok(a.put(`/v1/shipments/${s.id}/booking`).send({ version: 1, mode: 'sea_fcl', carrier: 'Sample Ocean Line', forwarder: 'Sample Freight Forwarders',
      portOfLoading: 'Mundra', freeDaysDemurrage: 5, freeDaysDetention: 7, demurrageRateInr: '1800', detentionRateInr: '950', ...b }), `book ${s.number}`);
    for (const [kind, offset] of milestones) await ok(a.post(`/v1/shipments/${s.id}/milestones`).send({ kind, occurredOn: ist(offset) }), `${kind} ${s.number}`);
    return s;
  };
  const shipped = {
    alNoor: await book(deals.alNoor.order!.number, { bookingNo: 'MUN-BK-40211', vessel: 'MV Sample Horizon', voyage: '118W', portOfDischarge: 'Jebel Ali',
      etd: ist(-42), eta: ist(-36), blNumber: 'SOLMUN0040211', blType: 'telex', containers: [{ number: containerNo('SOLU', '104420'), type: '20GP', seal: 'IN-SL-77812' }] },
      [['ready', -46], ['stuffed', -44], ['gate_in', -43], ['leo', -43], ['departed', -42], ['arrived', -36], ['discharged', -36], ['gate_out', -33], ['delivered', -32], ['empty_returned', -30]]),
    riyadh: await book(deals.riyadh.order!.number, { bookingNo: 'MUN-BK-40388', vessel: 'MV Sample Crescent', voyage: '044E', portOfDischarge: 'Jeddah',
      etd: ist(-24), eta: ist(-11), containers: [{ number: containerNo('SOLU', '106631'), type: '20GP', seal: 'IN-SL-78020' }, { number: containerNo('SOLU', '106644'), type: '20GP', seal: 'IN-SL-78021' }] },
      [['ready', -28], ['stuffed', -26], ['gate_in', -25], ['leo', -25], ['departed', -24], ['arrived', -11], ['discharged', -11], ['gate_out', -2]]),
    doha: await book(deals.doha.order!.number, { bookingNo: 'MUN-BK-40502', vessel: 'MV Sample Pearl', voyage: '209W', portOfDischarge: 'Hamad Port',
      etd: ist(-6), eta: ist(5), containers: [{ number: containerNo('SOLU', '208114'), type: '20GP', seal: 'IN-SL-78311' }, { number: containerNo('SOLU', '208127'), type: '20GP', seal: 'IN-SL-78312' }] },
      [['ready', -10], ['stuffed', -8], ['gate_in', -7], ['leo', -7], ['departed', -6]]),
    houston: await book(deals.houston.order!.number, { bookingNo: 'NSA-BK-77120', vessel: 'MV Sample Liberty', voyage: '031W',
      portOfLoading: 'Nhava Sheva (JNPT)', portOfDischarge: 'Houston', etd: ist(9), eta: ist(41),
      docCutoff: `${ist(2)}T17:00`, vgmCutoff: `${ist(4)}T12:00`, gateCutoff: `${ist(6)}T18:00` }, [['ready', -1]]),
    lagos: await book(deals.lagos.order!.number, { bookingNo: 'MUN-BK-31877', vessel: 'MV Sample Atlantic', voyage: '512S', portOfDischarge: 'Lagos (Apapa)',
      etd: ist(-470), eta: ist(-440) }, [['stuffed', -473], ['gate_in', -472], ['leo', -471], ['departed', -470], ['arrived', -440], ['discharged', -440], ['gate_out', -436], ['delivered', -434]]),
  };

  // Stock held for the Houston order until it ships.
  await ok(a.post('/v1/inventory/reservations').send({ salesOrderId: deals.houston.order!.id, productId: gvt, locationId: morbi, batch: 'LOT-2611-A', quantity: '3072' }), 'reserve');

  // --- Buyer payments --------------------------------------------------------------------------
  const register = await ok(a.get('/v1/finance/realisation'), 'register') as { shipmentId: string; currency: string; invoiceFc: string }[];
  const invoice = (id: string) => register.find((r) => r.shipmentId === id)!;
  const pay = async (shipmentId: string, share: number, daysAgo: number, ref: string, rate: string) => {
    const inv = invoice(shipmentId);
    const amount = (Number(inv.invoiceFc) * share).toFixed(2);
    await ok(a.post('/v1/finance/remittances').send({ receivedOn: ist(-daysAgo), currency: inv.currency, amountFc: amount, inrRate: rate, bankChargesFc: '0',
      reference: ref, irmNumber: `IRM-SAMPLE-${ref.slice(-4)}`, allocations: [{ shipmentId, amountFc: amount }] }), `payment ${ref}`);
  };
  await pay(shipped.alNoor.id, 0.3, 50, 'UTR-SBIN-2611-4021', '83.95');
  await pay(shipped.alNoor.id, 0.7, 20, 'UTR-SBIN-2611-4377', '84.32');
  await pay(shipped.riyadh.id, 0.3, 30, 'SWIFT-MT103-88120', '84.05');
  await pay(shipped.lagos.id, 0.35, 460, 'UTR-SBIN-2508-1190', '82.70');
  await ok(a.post('/v1/finance/remittances').send({ receivedOn: ist(-4), currency: 'USD', amountFc: '7200.00', inrRate: '84.40', bankChargesFc: '25',
    reference: 'SWIFT-MT103-90417', irmNumber: 'IRM-SAMPLE-0417' }), 'advance');

  // --- Purchasing: a purchase order part-received ----------------------------------------------
  const po = await ok(a.post('/v1/purchasing/orders').send({
    expectedVersion: 0, entityId, supplierId, deliveryLocationId: morbi, expectedDate: ist(4), terms: 'Deliver palletised and shrink-wrapped; 30 days credit.',
    salesOrderId: deals.houston.order!.id, lines: [{ productId: wall, quantity: '1500', unitPrice: '268.50', gstPct: '18' }, { productId: deck, quantity: '400', unitPrice: '702.00', gstPct: '18' }],
  }), 'purchase order');
  await ok(a.post(`/v1/purchasing/orders/${po.id}/status`).send({ action: 'approve', version: 1 }), 'po approve');
  await ok(a.post(`/v1/purchasing/orders/${po.id}/status`).send({ action: 'mark_sent', version: 2 }), 'po send');
  const poView = await ok(a.get(`/v1/purchasing/orders/${po.id}`), 'po read');
  await ok(a.post(`/v1/purchasing/orders/${po.id}/receipts`).send({ poVersion: poView.version, receivedOn: ist(-1), supplierChallan: 'DC-SAMPLE-2211', lines: [
    { poLineId: poView.lines[0].lineId, receivedQty: '1000', acceptedQty: '960', rejectReason: 'Chipped edges on 40 boxes', batch: 'SUP-2611-W' },
    { poLineId: poView.lines[1].lineId, receivedQty: '0', acceptedQty: '0' },
  ] }), 'goods receipt');

  // --- Tasks on Home -----------------------------------------------------------------------------
  for (const [deal, title, due] of [
    [deals.hamburg, 'Call Katrin about the slab quote before it lapses', 2], [deals.sydney, 'Send DAFF packing declaration template', 1],
    [deals.london, 'Approve the Thames quotation margin', 0], [deals.singapore, 'Courier sample boxes to Marina Bay', 3],
  ] as const) {
    await ok(a.post('/v1/tasks').send({ subjectType: 'sales.opportunity', subjectId: deal.id, title, dueDate: ist(due) }), 'task');
  }

  // --- Production: raw materials, active BOMs and work orders at different stages -------------------
  const kg = await first('uom', 'KGS');
  const lotOf = new Map<string, string>();
  const raw = async (sku: string, name: string, stock: string, batch: string) => {
    const id = (await ok(a.post('/v1/masters/product').send({ sku, name, hs_code_id: hs, base_uom_id: kg, batch_tracked: true, expiry_tracked: false, scomet_flag: false }), `material ${sku}`)).id as string;
    await ok(a.post('/v1/inventory/adjustments').send({ productId: id, locationId: morbi, batch, quantity: stock, reason: 'Opening stock from physical count (demo)' }), `stock ${sku}`);
    lotOf.set(id, batch);
    return id;
  };
  const clay = await raw('RM-CLAY-BALL', 'Ball clay (Bikaner)', '60000', 'CLY-2611');
  const feldspar = await raw('RM-FELDSPAR', 'Potash feldspar', '22000', 'FLD-2610');
  const glaze = await raw('RM-GLAZE-WHT', 'White glaze frit', '1500', 'GLZ-2611');
  const glazeAlt = await raw('RM-GLAZE-WHT2', 'White glaze frit (alternate mill)', '600', 'GLZ-2609');
  const bom = async (productId: string, outputQty: string, lines: { componentId: string; quantity: string; scrapPct?: string; substituteId?: string }[], note: string) => {
    const { id } = await ok(a.post('/v1/production/boms').send({ productId, outputQty, scrapPct: '1.5', note, lines }), 'bom');
    await ok(a.post(`/v1/production/boms/${id}/activate`), 'bom activate');
  };
  await bom(slab, '100', [{ componentId: clay, quantity: '1900', scrapPct: '3' }, { componentId: feldspar, quantity: '620' }, { componentId: glaze, quantity: '38', substituteId: glazeAlt }], 'Kiln line 2, 1210 °C cycle');
  await bom(gvt, '100', [{ componentId: clay, quantity: '940', scrapPct: '3' }, { componentId: feldspar, quantity: '300' }, { componentId: glaze, quantity: '22', substituteId: glazeAlt }], 'Kiln line 1, standard GVT body');
  const workOrder = (productId: string, plannedQty: string, due: number, note: string) =>
    ok(a.post('/v1/production/work-orders').send({ entityId, productId, locationId: morbi, plannedQty, dueOn: ist(due), note }), 'work order');
  const issueAll = async (id: string, version: number) => {
    const wo = await ok(a.get(`/v1/production/work-orders/${id}`), 'wo read');
    await ok(a.post(`/v1/production/work-orders/${id}/issues`).send({ version, lines: wo.materials.map((m: { productId: string; requiredQty: string }) => ({ productId: m.productId, quantity: m.requiredQty, batch: lotOf.get(m.productId) })) }), 'issue');
  };
  // Completed: GVT run with a little kiln scrap.
  const done = await workOrder(gvt, '400', -3, 'Replenish GVT stock for GCC repeat orders');
  await ok(a.post(`/v1/production/work-orders/${done.id}/status`).send({ action: 'release', version: 1 }), 'release');
  await issueAll(done.id, 2);
  await ok(a.post(`/v1/production/work-orders/${done.id}/reports`).send({ version: 3, producedQty: '250', scrapQty: '6', scrapReason: 'Edge cracks after kiln', batch: 'WO-2611-G1' }), 'report');
  await ok(a.post(`/v1/production/work-orders/${done.id}/reports`).send({ version: 4, producedQty: '138', batch: 'WO-2611-G1', complete: true }), 'complete');
  // In progress: slabs released, material issued, first shift reported.
  const running = await workOrder(slab, '300', 4, 'Slabs for the Houston and Hamburg orders');
  await ok(a.post(`/v1/production/work-orders/${running.id}/status`).send({ action: 'release', version: 1 }), 'release');
  await issueAll(running.id, 2);
  await ok(a.post(`/v1/production/work-orders/${running.id}/reports`).send({ version: 3, producedQty: '120', scrapQty: '3', scrapReason: 'Polishing chips', batch: 'WO-2612-S1' }), 'report');
  // Draft: planned for next week.
  await workOrder(gvt, '600', 9, 'Next week: GVT for the Doha project');


  await issueDemoDocuments(a, app.get(TradeDocumentsService));
  await seedDemoLeads(a);
  await seedDemoQuality(a);
  await seedDemoJobWork(a);
  console.log(JSON.stringify({ level: 'info', msg: 'demo activity seeded', enquiries: Object.keys(deals).length, shipments: Object.keys(shipped).length }));
  await app.close();
  await closeDb();
}

/**
 * Export documents for the demo orders (Document vault): pack configuration for every demo product, order
 * terms with ports, default packing, then the commercial invoice and packing list, built in-process so the
 * worker need not be running. Skips orders that already have documents.
 */
async function issueDemoDocuments(a: Agent, docs: TradeDocumentsService) {
  const master = async (kind: string, q: string) => (await ok(a.get(`/v1/masters/${kind}`).query({ q }), kind)).rows?.[0]?.id as string | undefined;
  for (const [sku, gross, l, w, h] of [['TILE-SLAB-60120', '28.5', '125', '64', '6'], ['TILE-WALL-3060', '15.2', '62', '32', '9'], ['TILE-OUT-6060R', '22', '62', '62', '6']] as const) {
    const productId = await master('product', sku);
    if (!productId) continue;
    const has = (await ok(a.get('/v1/masters/pack_config').query({ product_id: productId }), 'pack')).rows?.some((r: { product_id: string }) => r.product_id === productId);
    if (has) continue;
    await ok(a.post('/v1/masters/pack_config').send({
      product_id: productId, level: 'outer', package_type: 'box', units_per_pack: '1.000000', net_wt: String(Number(gross) - 0.6), tare_wt: '0.600000',
      gross_wt: gross, length_cm: l, width_cm: w, height_cm: h,
    }), `pack ${sku}`);
  }
  const loading = await master('port', 'Mundra');
  const done: string[] = [];
  for (const [title, port, place] of [
    ['Demo: Al Noor repeat order', 'Jebel Ali', 'Sharjah, UAE'], ['Demo: Riyadh showroom project', 'Jeddah', 'Riyadh, Saudi Arabia'],
    ['Demo: Brightline Q1 stocking order', 'New York', 'Houston, USA'],
  ] as const) {
    const enquiry = (await ok(a.get('/v1/sales/enquiries').query({ q: title }), 'find enquiry')).rows?.[0];
    if (!enquiry) continue;
    const path = `/v1/sales/enquiries/${enquiry.id}/trade`;
    let ws = await ok(a.get(path), 'workspace');
    if (!ws.order || ws.documents?.length) continue;
    if (!ws.order.terms) {
      await ok(a.patch(`${path}/order/terms`).send({
        expectedVersion: ws.order.version, loadingPortId: loading, dischargePortId: await master('port', port), finalDestination: place,
        partialShipment: false, transhipment: true, tolerancePct: '5', clauseIds: [],
      }), `terms ${title}`);
      ws = await ok(a.get(path), 'workspace');
    }
    await ok(a.patch(`${path}/packing`).send({ expectedVersion: ws.shipment.version, lines: ws.shipment.defaults }), `packing ${title}`);
    ws = await ok(a.get(path), 'workspace');
    await ok(a.post(`${path}/documents`).send({ expectedVersion: ws.shipment.version }), `documents ${title}`);
    while (await processNextJob('jobs', (job) => docs.process(job))) { /* build every queued PDF */ }
    done.push(title);
  }
  return done;
}

/** Leads from every channel for the Leads inbox. Skips if any lead exists. */
async function seedDemoLeads(a: Agent) {
  if (((await ok(a.get('/v1/leads'), 'leads')).total ?? 0) > 0) return;
  const L = (source: string, name: string, company: string, email: string, phone: string, country: string, productInterest: string, message: string, tags: string[] = []) =>
    ({ source, name, company, email, phone, country, productInterest, message, tags });
  await ok(a.post('/v1/leads/bulk').send({ rows: [
    L('indiamart', 'Yusuf Al Farsi', 'Muscat Tile Centre LLC', 'yusuf@muscattile.example', '+968 2400 0101', 'OM', 'GVT 600×1200 polished', 'Importer in Oman. Need CIF Sohar price for 2 × 40HC and samples.', ['gcc']),
    L('website', 'Elena Rossi', 'Casa Bella Interiors', 'elena@casabella.example', '+39 02 0000 0202', 'IT', 'Wood-look planks', 'Showroom owner. Please send catalogue and price list.', ['eu']),
    L('whatsapp', 'Ahmed Khan', 'AK Builders', 'ahmed@akbuilders.example', '+971 50 000 0303', 'AE', 'Outdoor anti-skid 20 mm', 'Project in Dubai Hills, 6000 sqm. What is your best rate?', ['project']),
    L('trade_fair', 'Daniel Weber', 'Weber Fliesen GmbH', 'd.weber@weberfliesen.example', '+49 89 0000 0404', 'DE', 'Large slabs', 'Met at Cersaie booth. Interested in distribution for Bavaria.', ['cersaie', 'distributor']),
    L('alibaba', 'Grace Mensah', 'Accra Home Depot', 'grace@accrahome.example', '+233 30 000 0505', 'GH', 'Wall tiles 300×600', 'Distributor. FOB Mundra price for 1 × 20GP please.', ['africa']),
    L('email', 'Sarah Mitchell', 'Coastal Renovations Inc.', 'sarah@coastalreno.example', '+1 305 000 0606', 'US', 'Porcelain pavers', 'Retail chain in Florida, reorder every quarter. Can you quote landed Miami?', ['usa']),
    L('referral', 'Rahul Menon', 'Menon Trading FZE', 'rahul@menontrading.example', '+971 4 000 0707', 'AE', 'GVT 600×600', 'Referred by Al Noor Ceramics. Trader looking for a second source.', ['referral']),
    L('ads', 'Fatima Zahra', 'Casablanca Ceramique', 'fz@casaceramique.example', '+212 522 000 808', 'MA', 'Glazed vitrified tiles', 'Saw your ad. Send price and minimum order.', ['meta-ads']),
    L('tradeindia', 'Peter Novak', 'Novak Stavby s.r.o.', 'peter@novakstavby.example', '+420 2 0000 0909', 'CZ', 'Slabs 800×1600', 'Contractor for a hotel. Need samples and lead time.', ['eu', 'project']),
    L('website', "Liam O'Connor", 'Emerald Tiles Ltd', 'liam@emeraldtiles.example', '+353 1 000 1010', 'IE', 'Bathroom wall tiles', 'Please call me back about pricing.', ['eu']),
    L('csv', 'Nguyen Van An', 'Saigon Build JSC', 'an.nguyen@saigonbuild.example', '+84 28 0000 1111', 'VN', 'GVT 600×600', 'From the Vietbuild visitor list.', ['asean']),
    L('manual', 'Omar Siddiqui', 'Karachi Floors', 'omar@karachifloors.example', '+92 21 0000 1212', 'PK', 'Ceramic floor tiles', 'Called the office asking for a distributor price.', []),
  ] }), 'demo leads');
  const leads = (await ok(a.get('/v1/leads'), 'leads')).rows as { id: string; version: number; name: string }[];
  const byName = (n: string) => leads.find((l) => l.name === n)!;
  for (const [name, body] of [
    ['Yusuf Al Farsi', { status: 'qualified', note: 'Called. 2 × 40HC monthly from February; samples couriered.' }],
    ['Ahmed Khan', { status: 'contacted', note: 'Sent rate card on WhatsApp; site visit next week.' }],
    ['Daniel Weber', { status: 'contacted', note: 'Shared distributor terms by email.' }],
    ['Omar Siddiqui', { status: 'lost', lostReason: 'Price too high versus local supply' }],
  ] as const) {
    const l = byName(name);
    await ok(a.patch(`/v1/leads/${l.id}`).send({ version: l.version, ...body }), `lead ${name}`);
  }
}

/** Gives the demo buyers to the sales executive so that `own`-scoped user also sees a full demo. */
async function assignDemoBuyers() {
  await sysDb().execute(sql`update mdm.buyer b set owner_id = u.id, updated_at = now() from core."user" u
    where u.email = 'sales@demo.jahaaz.local' and b.owner_id is distinct from u.id
      and b.tenant_id = (select m.tenant_id from core.membership m where m.user_id = u.id limit 1)`);
}

/** Meetings over the next two weeks and this month's targets, for the Calendar page. Skips if any meeting exists. */
async function seedDemoCalendar(a: Agent) {
  if (((await ok(a.get('/v1/appointments').query({ days: 60 }), 'appointments')) as unknown[]).length) return;
  const at = (days: number, istTime: string) => new Date(`${ist(days)}T${istTime}:00+05:30`).toISOString();
  for (const m of [
    { title: 'Price call: 2 × 40HC GVT trial order', withName: 'Yusuf Al Farsi (Muscat Tile Centre)', startsAt: at(0, '16:30'), timeZone: 'Asia/Muscat', kind: 'video', meetingLink: 'https://meet.example.com/jahaaz-yusuf', minutes: 30 },
    { title: 'Distributor terms for Bavaria', withName: 'Daniel Weber (Weber Fliesen)', startsAt: at(1, '14:00'), timeZone: 'Europe/Berlin', kind: 'video', meetingLink: 'https://meet.example.com/jahaaz-weber', minutes: 45 },
    { title: 'Site visit follow-up, Dubai Hills project', withName: 'Ahmed Khan (AK Builders)', startsAt: at(2, '12:00'), timeZone: 'Asia/Dubai', kind: 'call', minutes: 20 },
    { title: 'Quarterly reorder review', withName: 'Megan Carter (Brightline)', startsAt: at(3, '19:30'), timeZone: 'America/Chicago', kind: 'video', meetingLink: 'https://meet.example.com/jahaaz-brightline', minutes: 30 },
    { title: 'Factory visit and slab inspection', withName: 'Hamad Al Thani (Doha Elite)', startsAt: at(6, '11:00'), timeZone: 'Asia/Qatar', kind: 'visit', minutes: 120 },
    { title: 'Stand meetings at Coverings', withName: 'Trade fair visitors', startsAt: at(10, '20:00'), timeZone: 'America/New_York', kind: 'trade_fair', minutes: 240 },
  ]) await ok(a.post('/v1/appointments').send(m), `meeting ${m.title}`);
  const people = (await ok(a.get('/v1/people'), 'people')) as { userId: string; name: string }[];
  const month = new Date().toISOString().slice(0, 7);
  for (const [i, p] of people.entries()) {
    await ok(a.post('/v1/targets').send({ userId: p.userId, month, currency: 'USD', orderValue: i === 0 ? '120000' : '80000', qualifiedLeads: i === 0 ? 12 : 8 }), `target ${p.name}`);
  }
}

main().catch(async (e) => {
  console.error(e);
  await closeDb().catch(() => undefined);
  process.exit(1);
});

/** Quality demo: passed incoming and pre-shipment checks, a failed slab lot on hold, a manual hold. Skips if any inspection exists. */
async function seedDemoQuality(a: Agent) {
  if ((await ok<unknown[]>(a.get('/v1/quality/inspections'), 'qc check')).length) return;
  const id = async (kind: string, q: string) => {
    const rows: { id: string; sku?: string }[] = (await ok(a.get(`/v1/masters/${kind}`).query({ q }), `find ${kind} ${q}`)).rows ?? [];
    const row = kind === 'product' ? rows.find((r) => r.sku === q) : rows[0];
    if (!row) throw new Error(`demo seed: no ${kind} matching "${q}"`);
    return row.id as string;
  };
  const wo = async (status: string, sku: string) => (await ok(a.get('/v1/production/work-orders').query({ status, q: sku }), 'wo find')).rows?.[0]?.id as string | undefined;
  const [morbi, clay, glaze, glazeAlt, gvt, slab] = await Promise.all([
    id('location', 'Morbi'), id('product', 'RM-CLAY-BALL'), id('product', 'RM-GLAZE-WHT'), id('product', 'RM-GLAZE-WHT2'), id('product', 'TILE-PGVT-6060'), id('product', 'TILE-SLAB-60120'),
  ]);
  const [done, running] = await Promise.all([wo('completed', 'TILE-PGVT-6060'), wo('released', 'TILE-SLAB-60120')]);
  const inspect = (body: Record<string, unknown>) => ok(a.post('/v1/quality/inspections').send({ locationId: morbi, ...body }), 'inspection');
  await inspect({ stage: 'incoming', productId: clay, batch: 'CLY-2611', lotSize: 600, sampleSize: 80, acceptNo: 5, major: 2, minor: 4, note: 'Moisture 6.1%, plasticity within spec' });
  await inspect({ stage: 'incoming', productId: glaze, batch: 'GLZ-2611', lotSize: 60, sampleSize: 13, acceptNo: 1, minor: 1 });
  await inspect({ stage: 'pre_shipment', productId: gvt, batch: 'WO-2611-G1', lotSize: 388, sampleSize: 50, acceptNo: 3, major: 1, minor: 6, workOrderId: done, note: 'Shade, calibre and flatness checked against buyer spec' });
  await inspect({ stage: 'in_process', productId: slab, batch: 'WO-2612-S1', lotSize: 120, sampleSize: 32, acceptNo: 2, major: 4, minor: 3, workOrderId: running, note: 'Polish gloss below 85 GU on 4 slabs' });
  await ok(a.post('/v1/quality/holds').send({ productId: glazeAlt, locationId: morbi, batch: 'GLZ-2609', reason: 'Awaiting lab report on frit fusion range' }), 'hold');
}

/** Job-work demo: slabs out for edge rectification, one partial return in, one challan still out. Skips if any order exists. */
async function seedDemoJobWork(a: Agent) {
  if ((await ok<unknown[]>(a.get('/v1/production/job-work'), 'jw check')).length) return;
  const find = async (kind: string, q: string) => {
    const rows: { id: string; sku?: string }[] = (await ok(a.get(`/v1/masters/${kind}`).query({ q }), `find ${kind} ${q}`)).rows ?? [];
    const row = kind === 'product' ? rows.find((r) => r.sku === q) : rows[0];
    if (!row) throw new Error(`demo seed: no ${kind} matching "${q}"`);
    return row.id;
  };
  const [entityId, morbi, slab, hs, box] = await Promise.all([find('legal_entity', ''), find('location', 'Morbi'), find('product', 'TILE-SLAB-60120'), find('hs_code', '69072100'), find('uom', 'BOX')]);
  // Find-or-create everything, so a run that failed half-way (or a tenant seeded before job work existed) completes.
  const series: { doc_type: string; fy: string; legal_entity_id: string }[] = (await ok(a.get('/v1/masters/number_series').query({ pageSize: 200 }), 'series')).rows ?? [];
  if (!series.some((r) => r.doc_type === 'job_work' && r.fy === '2026-27' && r.legal_entity_id === entityId)) {
    await ok(a.post('/v1/masters/number_series').send({ legal_entity_id: entityId, doc_type: 'job_work', fy: '2026-27', prefix: 'JW/GJ/26-27/', padding: 3, next_value: 1 }), 'jw series');
  }
  let raw = await find('product', 'SLAB-60120-RAW').catch(() => null);
  if (!raw) {
    raw = (await ok(a.post('/v1/masters/product').send({ sku: 'SLAB-60120-RAW', name: 'Porcelain slab 600×1200 mm, unrectified', hs_code_id: hs, base_uom_id: box, batch_tracked: true, expiry_tracked: false, scomet_flag: false }), 'raw slab')).id as string;
    await ok(a.post('/v1/inventory/adjustments').send({ productId: raw, locationId: morbi, batch: 'RAW-2611', quantity: '900', reason: 'Opening stock from physical count (demo)' }), 'raw stock');
  }
  const worker = await find('party', 'Shree Ambica Rectification Works').catch(async () =>
    (await ok(a.post('/v1/masters/party').send({ kind: 'job_worker', legal_name: 'Shree Ambica Rectification Works' }), 'job worker')).id as string);
  const { id } = await ok(a.post('/v1/production/job-work').send({
    entityId, partyId: worker, process: 'Edge rectification and calibration', inputProductId: raw, outputProductId: slab, locationId: morbi,
    yieldPct: '97', allowedWastagePct: '1.5', ratePerUnit: '18', note: 'Rate per box returned; transport by party',
  }), 'job work');
  const day = (n: number) => new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
  await ok(a.post(`/v1/production/job-work/${id}/send`).send({ version: 1, quantity: '500', batch: 'RAW-2611', sentOn: day(-12), vehicle: 'GJ-36-T-4471' }), 'challan 1');
  await ok(a.post(`/v1/production/job-work/${id}/send`).send({ version: 2, quantity: '300', batch: 'RAW-2611', sentOn: day(-4), vehicle: 'GJ-36-T-4471' }), 'challan 2');
  await ok(a.post(`/v1/production/job-work/${id}/receive`).send({ version: 3, processedQty: '465.6', wastageQty: '6', batch: 'JW-2611-R1', receivedOn: day(-2), partyChallan: 'SARW/118' }), 'return');
}
