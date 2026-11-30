import { afterAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Deal, PipelineBoard } from '@jahaaz/shared';
import { closeDb, sysDb } from '../src/db/client';
import { clock } from '../src/db/schema';
import { A_OWNER, A_SALES, B_OWNER, getApp, login } from './helpers';

type Agent = Awaited<ReturnType<typeof login>>;

afterAll(async () => {
  await (await getApp()).close();
  await closeDb();
});

const first = async (agent: Agent, kind: string, q: string) => (await agent.get(`/v1/masters/${kind}`).query({ q }).expect(200)).body.rows[0].id as string;

async function enquiry(agent: Agent, title: string) {
  const [buyerId, productId] = await Promise.all([first(agent, 'buyer', 'Gulf Demo'), first(agent, 'product', 'TILE-PGVT-6060')]);
  const { body } = await agent.post('/v1/sales/enquiries').send({ title, buyerId, lines: [{ productId, quantity: '500' }] }).expect(201);
  return body.id as string;
}

const board = async (agent: Agent): Promise<PipelineBoard> => (await agent.get('/v1/sales/pipeline').expect(200)).body;
const stageOf = (b: PipelineBoard, name: string) => b.stages.find((stage) => stage.name === name)!;

describe('sales pipeline', () => {
  it('moves a deal through configured stages with values, reasons, next-step clocks and version checks', async () => {
    const owner = await login(A_OWNER);
    const id = await enquiry(owner, 'Pipeline tiles for Doha');
    const start = await board(owner);
    expect(start.stages.map(({ name }) => name)).toEqual(['New enquiry', 'Sampling', 'Quoted', 'Negotiation', 'PI sent', 'Won', 'Lost']);
    expect(stageOf(start, 'New enquiry').deals.map((deal) => deal.id)).toContain(id);

    const { deal } = (await owner.get(`/v1/sales/enquiries/${id}/deal`).expect(200)).body as { deal: Deal };
    const usd = await first(owner, 'currency', 'USD');
    const path = `/v1/sales/enquiries/${id}/deal`;
    const due = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const negotiation = stageOf(start, 'Negotiation').id;
    await owner.patch(path).send({ expectedVersion: deal.version, stageId: negotiation, estimateValue: '5000' }).expect(400);
    await owner.patch(path).send({ expectedVersion: deal.version, stageId: negotiation, nextStepDue: due }).expect(400);
    const moved = await owner.patch(path).send({
      expectedVersion: deal.version, stageId: negotiation, estimateValue: '5000', estimateCurrencyId: usd,
      nextStep: 'Call buyer about freight', nextStepDue: due, competitors: 'Two Morbi exporters',
    }).expect(200);
    await owner.patch(path).send({ expectedVersion: deal.version, stageId: negotiation }).expect(409);

    const after = stageOf(await board(owner), 'Negotiation');
    expect(after.deals.find((d) => d.id === id)).toMatchObject({
      value: '5000.0000', currency: 'USD', valueSource: 'estimate', probabilityPct: 60, nextStep: 'Call buyer about freight', nextStepDue: due,
    });
    expect(after.totals.find((total) => total.currency === 'USD')?.weighted).toMatch(/^\d+\.\d{2}$/);
    const [timer] = await sysDb().select().from(clock).where(and(eq(clock.subject_id, id), eq(clock.subject_type, 'sales.opportunity.next_step')));
    expect(timer).toMatchObject({ status: 'warning', next_action: 'Call buyer about freight' });

    await owner.patch(path).send({ expectedVersion: moved.body.version, stageId: stageOf(start, 'Won').id }).expect(409);
    const lost = stageOf(start, 'Lost').id;
    await owner.patch(path).send({ expectedVersion: moved.body.version, stageId: lost }).expect(400);
    await owner.patch(path).send({ expectedVersion: moved.body.version, stageId: lost, outcomeReason: 'Price above competitor' }).expect(200);
    const [closed] = await sysDb().select().from(clock).where(and(eq(clock.subject_id, id), eq(clock.subject_type, 'sales.opportunity.next_step')));
    expect(closed?.status).toBe('met');
    expect(stageOf(await board(owner), 'Lost').deals.find((d) => d.id === id)).toMatchObject({ outcomeReason: 'Price above competitor', nextStepDue: null });

    const audit = (await owner.get('/v1/audit/record').query({ entity: 'sales.opportunity', id }).expect(200)).body;
    expect(audit.some((row: { action: string; after: { outcome_reason?: string } }) => row.action === 'update' && row.after.outcome_reason === 'Price above competitor')).toBe(true);
  });

  it('shows sales staff only their own buyers and hides deals from other workspaces', async () => {
    const owner = await login(A_OWNER);
    const id = await enquiry(owner, 'Owner-only pipeline deal');
    const sales = await login(A_SALES);
    const visible = (await board(sales)).stages.flatMap((stage) => stage.deals.map((deal) => deal.id));
    expect(visible).not.toContain(id);
    await sales.get(`/v1/sales/enquiries/${id}/deal`).expect(404);
    const other = await login(B_OWNER);
    await other.get(`/v1/sales/enquiries/${id}/deal`).expect(404);
    const stage = stageOf(await board(other), 'Sampling').id;
    await other.patch(`/v1/sales/enquiries/${id}/deal`).send({ expectedVersion: 1, stageId: stage }).expect(404);
  });
});
