import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import type { TradeWorkspace } from '@jahaaz/shared';
import { Can } from '../core/http';
import { TradeService } from './trade';
import { TradeDocumentsService } from './trade-documents';

const READ = ['buyers.read', 'products.read'];
const WRITE = [...READ, 'buyers.write'];

@Controller('v1/sales/enquiries/:id/trade') @Can(...READ)
export class TradeController {
  constructor(private readonly sales: TradeService, private readonly documents: TradeDocumentsService) {}

  @Get()
  async workspace(@Param('id') id: string): Promise<TradeWorkspace> {
    const { shipmentId, ...workspace } = await this.sales.workspace(id);
    return { ...workspace, ...await this.documents.history(shipmentId, workspace.shipment?.packing) };
  }

  @Post('quote') @Can(...WRITE, 'company.read', 'reference.read')
  quote(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.saveQuote(id, body);
  }

  @Post('quote/status')
  status(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.advanceQuote(id, body);
  }

  @Post('proforma') @Can(...WRITE)
  proforma(@Param('id') id: string) {
    return this.sales.makeProforma(id);
  }

  @Post('order') @Can(...WRITE)
  order(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.confirmOrder(id, body);
  }

  @Patch('order/terms') @Can(...WRITE, 'reference.read')
  terms(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.saveTerms(id, body);
  }

  @Patch('order/milestones') @Can(...WRITE)
  milestones(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.saveMilestones(id, body);
  }

  @Patch('packing') @Can(...WRITE)
  packing(@Param('id') id: string, @Body() body: unknown) {
    return this.sales.savePacking(id, body);
  }

  @Post('documents') @Can(...READ, 'documents.issue')
  issue(@Param('id') id: string, @Body() body: unknown) {
    return this.documents.queue(id, body);
  }

  @Get('documents/:revisionId/pdf')
  async pdf(@Param('id') id: string, @Param('revisionId') revisionId: string, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.documents.pdf(id, revisionId));
  }

  @Get('documents/:revisionId/combined.pdf')
  async combined(@Param('id') id: string, @Param('revisionId') revisionId: string, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.documents.combinedPdf(id, revisionId));
  }

  @Get('quote/:revision/pdf')
  async quotePdf(@Param('id') id: string, @Param('revision', ParseIntPipe) revision: number, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.documents.offerPdf(id, 'quotation', revision));
  }

  @Get('order/contract.pdf')
  async contract(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.documents.contractPdf(id));
  }

  @Get('proforma/pdf')
  async proformaPdf(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.documents.offerPdf(id, 'proforma_invoice'));
  }
}

function send(res: Response, { bytes, filename }: { bytes: Buffer; filename: string }) {
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${filename}"` });
}
