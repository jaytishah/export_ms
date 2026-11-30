import { Body, Controller, Get, Injectable, Param, Patch } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Dec, UpdateDealSchema, type Deal, type PipelineBoard, type StageOutcome } from '@jahaaz/shared';
import { upsertExpiryClock } from '../core/clocks';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { buyer, currency, opportunity, pipeline_stage, quotation, quoteRevision } from '../db/schema';
import { TradeService } from './trade';

const READ = ['buyers.read', 'products.read'];

@Injectable()
export class PipelineService {
  constructor(private readonly sales: TradeService) {}

  private stages() {
    return db().select({
      id: sql<string>`${pipeline_stage.id}`, name: sql<string>`${pipeline_stage.name}`,
      probabilityPct: sql<number>`${pipeline_stage.probability_pct}`, outcome: sql<StageOutcome>`${pipeline_stage.outcome}`,
    }).from(pipeline_stage).where(isNull(pipeline_stage.archived_at)).orderBy(asc(pipeline_stage.sort_order), asc(pipeline_stage.name));
  }

  private async deals(ids?: string[]) {
    const c = ctx();
    const rows = await db().select({
      id: opportunity.id, title: opportunity.title, buyerName: sql<string>`${buyer.legal_name}`, ownerId: opportunity.owner_id,
      version: opportunity.version, stageId: opportunity.stage_id, estimateValue: opportunity.estimate_value,
      estimateCurrencyId: opportunity.estimate_currency_id, estimateCurrency: sql<string | null>`${currency.code}`,
      expectedClose: opportunity.expected_close, nextStep: opportunity.next_step, nextStepDue: opportunity.next_step_due,
      competitors: opportunity.competitors, outcomeReason: opportunity.outcome_reason, quoteStatus: quotation.status,
      quoteTotal: sql<string | null>`${quoteRevision.snapshot}->>'total'`,
      quoteCurrency: sql<string | null>`${quoteRevision.snapshot}->'currency'->>'code'`,
    }).from(opportunity).innerJoin(buyer, eq(buyer.id, opportunity.buyer_id))
      .leftJoin(currency, eq(currency.id, opportunity.estimate_currency_id))
      .leftJoin(quotation, eq(quotation.opportunity_id, opportunity.id))
      .leftJoin(quoteRevision, and(eq(quoteRevision.quotation_id, quotation.id), eq(quoteRevision.revision, quotation.revision)))
      .where(and(c.scope === 'own' ? eq(buyer.owner_id, c.userId!) : undefined, ids ? inArray(opportunity.id, ids) : undefined))
      // ponytail: whole visible pipeline in one query; paginate per stage once a workspace holds thousands of deals.
      .orderBy(sql`${opportunity.next_step_due} asc nulls last`, desc(opportunity.created_at)).limit(2000);
    return rows.map(({ quoteTotal, quoteCurrency, estimateCurrency, ...row }) => ({
      ...row,
      value: quoteTotal ?? row.estimateValue,
      currency: quoteTotal ? quoteCurrency : estimateCurrency,
      valueSource: quoteTotal ? 'quote' as const : row.estimateValue ? 'estimate' as const : null,
    }));
  }

  /**
   * Stage for each deal: its saved stage; if never moved (or its stage was archived), the first won stage once the
   * quotation is accepted, otherwise the first open stage.
   */
  private place(stages: Awaited<ReturnType<PipelineService['stages']>>, deal: { stageId: string | null; quoteStatus: string | null }) {
    if (!stages.length) throw conflict('Add pipeline stages under Company setup first');
    const fallback = deal.quoteStatus === 'accepted' ? 'won' : 'open';
    return stages.find((s) => s.id === deal.stageId) ?? stages.find((s) => s.outcome === fallback) ?? stages[0]!;
  }

  async board(): Promise<PipelineBoard> {
    const stages = await this.stages();
    const byStage = new Map(stages.map((stage) => [stage.id, [] as Deal[]]));
    for (const deal of await this.deals()) {
      const stage = this.place(stages, deal);
      byStage.get(stage.id)!.push({ ...deal, stageId: stage.id, probabilityPct: stage.probabilityPct });
    }
    return {
      stages: stages.map((stage) => {
        const deals = byStage.get(stage.id)!;
        const sums = new Map<string, Dec>();
        for (const deal of deals) if (deal.value && deal.currency) sums.set(deal.currency, (sums.get(deal.currency) ?? new Dec(0)).plus(deal.value));
        const totals = [...sums].map(([code, value]) => ({
          currency: code, value: value.toFixed(2), weighted: value.times(stage.probabilityPct).div(100).toFixed(2),
        }));
        return { ...stage, deals, totals };
      }),
    };
  }

  async deal(id: string): Promise<{ deal: Deal; stages: Awaited<ReturnType<PipelineService['stages']>> }> {
    await this.sales.enquiry(id);
    const [deal] = await this.deals([id]);
    if (!deal) throw notFound('Enquiry');
    const stages = await this.stages();
    const stage = this.place(stages, deal);
    return { deal: { ...deal, stageId: stage.id, probabilityPct: stage.probabilityPct }, stages };
  }

  async update(id: string, input: unknown) {
    const change = UpdateDealSchema.parse(input);
    const enquiry = await this.sales.enquiry(id, true);
    const [current] = await db().select({ version: opportunity.version }).from(opportunity).where(eq(opportunity.id, id));
    if (current!.version !== change.expectedVersion) throw conflict('This deal changed. Reload it before saving.');
    const stage = (await this.stages()).find((s) => s.id === change.stageId);
    if (!stage) throw badRequest('Choose an active pipeline stage', { stageId: 'Unknown stage' });
    const reason = change.outcomeReason || null;
    if (stage.outcome === 'lost' && !reason) throw badRequest('Give a reason before marking the deal lost', { outcomeReason: 'Required for lost deals' });
    if (stage.outcome === 'won' && (await this.sales.currentQuote(id))?.head.status !== 'accepted') {
      throw conflict('Record quotation acceptance before marking the deal won');
    }
    const value = change.estimateValue || null;
    const currencyId = change.estimateCurrencyId || null;
    if (!!value !== !!currencyId) throw badRequest('Give both the estimated value and its currency', { estimateCurrencyId: 'Choose a currency' });
    const nextStep = change.nextStep || null;
    const open = stage.outcome === 'open';
    const nextStepDue = open ? change.nextStepDue || null : null;
    if (nextStepDue && !nextStep) throw badRequest('Describe the next step for its due date', { nextStep: 'Required with a due date' });

    const version = current!.version + 1;
    await db().update(opportunity).set({
      stage_id: stage.id, estimate_value: value, estimate_currency_id: currencyId, expected_close: change.expectedClose || null,
      next_step: nextStep, next_step_due: nextStepDue, competitors: change.competitors || null, outcome_reason: reason,
      version, updated_by: ctx().userId, updated_at: new Date(),
    }).where(eq(opportunity.id, id));
    // Next-step SLA: warns the owner 2 days and 1 day ahead; closed when the step is cleared or the deal is won or lost.
    await upsertExpiryClock({
      subjectType: 'sales.opportunity.next_step', subjectId: id, title: `${enquiry.title}: ${nextStep ?? 'next step'}`,
      dueDate: nextStepDue, ownerId: enquiry.ownerId, warnDays: [2, 1], nextAction: nextStep ?? undefined,
    });
    await emit({ type: 'sales.opportunity.staged', aggregateType: 'sales.opportunity', aggregateId: id, payload: { stageId: stage.id, outcome: stage.outcome } });
    return { version };
  }
}

@Controller('v1/sales') @Can(...READ)
export class PipelineController {
  constructor(private readonly pipeline: PipelineService) {}

  @Get('pipeline')
  board() {
    return this.pipeline.board();
  }

  @Get('enquiries/:id/deal')
  deal(@Param('id') id: string) {
    return this.pipeline.deal(id);
  }

  @Patch('enquiries/:id/deal') @Can(...READ, 'buyers.write')
  update(@Param('id') id: string, @Body() body: unknown) {
    return this.pipeline.update(id, body);
  }
}
