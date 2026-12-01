import 'reflect-metadata';
import { Controller, Get, Module, Res, type INestApplication } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import type { Response } from 'express';
import { sql } from 'drizzle-orm';
import { sysDb } from './db/client';
import { AuthController, AuthService } from './core/auth';
import { ErrorFilter } from './core/errors';
import { AuthGuard, Public, TxInterceptor, contextMiddleware } from './core/http';
import {
  AttachmentsController, AuditController, ClocksController, CommentsController, CustomFieldsController, FilesController,
  NotificationsController, SavedViewsController, SearchController, SettingsController,
} from './core/workspace';
import { MastersController, MastersService } from './modules/masters';
import { AdminController } from './modules/admin';
import { ImportService, ImportsController } from './modules/imports';
import { EnquiriesController } from './modules/enquiries';
import { PipelineController, PipelineService } from './modules/pipeline';
import { SalesListsController } from './modules/sales-lists';
import { SamplesController } from './modules/samples';
import { TasksController } from './modules/tasks';
import { ShipmentsController } from './modules/shipments';
import { FinanceController } from './modules/finance';
import { AiController } from './modules/ai';
import { LeadRulesController, LeadsController, PublicLeadFormsController } from './modules/leads';
import { AppointmentsController, TargetsController } from './modules/calendar';
import { BomsController, MrpController, TraceController, WorkOrdersController } from './modules/production';
import { QualityController } from './modules/quality';
import { JobWorkController } from './modules/job-work';
import { StockCountsController } from './modules/stock-count';
import { GoodsReceiptsController, InventoryController, StockMovesController, StockReservationsController } from './modules/inventory';
import { PurchasingController, PurchasingSalesOrdersController } from './modules/purchasing';
import { TradeController } from './modules/trade-controller';
import { TradeService } from './modules/trade';
import { TradeDocumentsService } from './modules/trade-documents';
import { metrics } from './core/metrics';

@Controller()
class HealthController {
  @Public() @Get('health')
  health() {
    return { ok: true };
  }

  @Public() @Get('ready')
  async ready() {
    await sysDb().execute(sql`select 1`);
    return { ok: true };
  }

  @Public() @Get('metrics')
  metrics(@Res() res: Response) {
    res.type('text/plain').send(metrics.render());
  }
}

@Module({
  controllers: [
    HealthController, AuthController, MastersController, AdminController, ImportsController, SearchController, AuditController,
    CommentsController, FilesController, AttachmentsController, NotificationsController, CustomFieldsController,
    SavedViewsController, SettingsController, ClocksController, EnquiriesController, TradeController, PipelineController, SalesListsController, SamplesController, TasksController, PurchasingController, PurchasingSalesOrdersController, GoodsReceiptsController, InventoryController, StockMovesController, StockReservationsController, ShipmentsController, FinanceController, AiController, AppointmentsController, TargetsController, LeadRulesController, LeadsController, PublicLeadFormsController, BomsController, WorkOrdersController, MrpController, TraceController, QualityController, JobWorkController, StockCountsController,
  ],
  providers: [
    AuthService, MastersService, ImportService, TradeService, TradeDocumentsService, PipelineService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TxInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  // Behind a reverse proxy, TRUST_PROXY=<hops> makes req.ip the client address (login throttling, session audit).
  if (process.env.TRUST_PROXY) app.getHttpAdapter().getInstance().set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  app.use((_req: unknown, res: Response, next: () => void) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    next();
  });
  app.use(cookieParser());
  app.use(metrics.middleware);
  app.use(contextMiddleware);
  return app;
}
