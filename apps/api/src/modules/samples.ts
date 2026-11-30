import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { AdvanceSampleSchema, CreateSampleSchema, SAMPLE_STATUSES, type Sample } from '@jahaaz/shared';
import { ctx, db } from '../core/context';
import { badRequest, conflict, notFound } from '../core/errors';
import { Can } from '../core/http';
import { emit } from '../core/platform';
import { uuidv7 } from '../core/util';
import { product, sample, uom } from '../db/schema';
import { indiaDate, TradeService } from './trade';

const READ = ['buyers.read', 'products.read'];

/** Samples against an enquiry: request, produce, dispatch by courier, deliver, record buyer feedback (1.3.6). */
@Controller('v1/sales/enquiries/:id/samples') @Can(...READ)
export class SamplesController {
  constructor(private readonly sales: TradeService) {}

  @Get()
  async list(@Param('id') id: string): Promise<Sample[]> {
    await this.sales.enquiry(id);
    const rows = await db().select({
      id: sample.id, version: sample.version, productName: sql<string>`${product.name}`, sku: sql<string>`${product.sku}`,
      quantity: sample.quantity, unit: sql<string>`${uom.code}`, purpose: sample.purpose, costInr: sample.cost_inr,
      status: sample.status, courier: sample.courier, awb: sample.awb, dispatchedOn: sample.dispatched_on,
      deliveredOn: sample.delivered_on, feedback: sample.feedback, approved: sample.approved, createdAt: sample.created_at,
    }).from(sample).innerJoin(product, eq(product.id, sample.product_id)).innerJoin(uom, eq(uom.id, sample.uom_id))
      .where(eq(sample.opportunity_id, id)).orderBy(asc(sample.created_at));
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  @Post() @Can(...READ, 'buyers.write')
  async create(@Param('id') id: string, @Body() body: unknown) {
    const input = CreateSampleSchema.parse(body);
    await this.sales.enquiry(id, true);
    const [item] = await db().select({ unitId: sql<string>`${product.base_uom_id}` }).from(product)
      .where(and(eq(product.id, input.productId), isNull(product.archived_at)));
    if (!item) throw badRequest('Choose an active product from this workspace', { productId: 'Unknown product' });
    const c = ctx();
    const sampleId = uuidv7();
    await db().insert(sample).values({
      id: sampleId, tenant_id: c.tenantId!, opportunity_id: id, product_id: input.productId, uom_id: item.unitId,
      quantity: input.quantity, purpose: input.purpose, cost_inr: input.costInr || null, status: 'requested',
      created_by: c.userId, updated_by: c.userId,
    });
    await emit({ type: 'sales.sample.requested', aggregateType: 'sales.sample', aggregateId: sampleId });
    return { id: sampleId };
  }

  @Patch(':sampleId') @Can(...READ, 'buyers.write')
  async advance(@Param('id') id: string, @Param('sampleId', ParseUUIDPipe) sampleId: string, @Body() body: unknown) {
    const step = AdvanceSampleSchema.parse(body);
    await this.sales.enquiry(id, true);
    const [current] = await db().select().from(sample).where(and(eq(sample.id, sampleId), eq(sample.opportunity_id, id)));
    if (!current) throw notFound('Sample');
    if (current.version !== step.version) throw conflict('This sample changed. Reload it before saving.');
    if (SAMPLE_STATUSES.indexOf(step.to) !== SAMPLE_STATUSES.indexOf(current.status) + 1) {
      throw conflict('Complete the previous sample step first');
    }
    const today = indiaDate();
    await db().update(sample).set({
      status: step.to,
      ...(step.to === 'dispatched' ? { courier: step.courier, awb: step.awb, dispatched_on: today } : {}),
      ...(step.to === 'delivered' ? { delivered_on: today } : {}),
      ...(step.to === 'feedback' ? { feedback: step.feedback, approved: step.approved } : {}),
      version: current.version + 1, updated_by: ctx().userId, updated_at: new Date(),
    }).where(eq(sample.id, sampleId));
    await emit({ type: `sales.sample.${step.to}`, aggregateType: 'sales.sample', aggregateId: sampleId });
    return { version: current.version + 1 };
  }
}
