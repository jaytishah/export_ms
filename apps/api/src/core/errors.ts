import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new AppError(404, 'not_found', `${what} not found`);
export const forbidden = (msg = 'You do not have permission to do that') => new AppError(403, 'forbidden', msg);
export const badRequest = (msg: string, fields?: Record<string, string>) => new AppError(400, 'bad_request', msg, fields);
export const conflict = (msg: string) => new AppError(409, 'conflict', msg);

export function zodFields(e: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[i.path.join('.') || '_'] ??= i.message;
  return out;
}

// Postgres errors mapped to user-meaningful responses. Raw DB messages never reach the client.
const PG: Record<string, [number, string, string]> = {
  '23505': [409, 'duplicate', 'A record with these details already exists'],
  '23503': [400, 'reference', 'This refers to a record that does not exist or is still in use'],
  '42501': [403, 'forbidden', 'This action is not allowed'],
  '23514': [400, 'invalid', 'A value failed a database check'],
  '22P02': [404, 'not_found', 'Record not found'],
};

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private log = new Logger('http');
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request & { ctx?: { requestId: string } }>();
    const correlationId = req.ctx?.requestId;
    let status = 500;
    let body: Record<string, unknown> = { code: 'internal', message: 'Something went wrong' };
    if (err instanceof AppError) {
      status = err.status;
      body = { code: err.code, message: err.message, fields: err.fields };
    } else if (err instanceof ZodError) {
      status = 400;
      body = { code: 'validation', message: 'Please fix the highlighted fields', fields: zodFields(err) };
    } else if (err instanceof HttpException) {
      status = err.getStatus();
      body = { code: 'http', message: err.message };
    } else {
      const code = (err as { code?: string; cause?: { code?: string } })?.cause?.code ?? (err as { code?: string })?.code;
      const mapped = code ? PG[code] : undefined;
      if (mapped) [status, body] = [mapped[0], { code: mapped[1], message: mapped[2] }];
    }
    if (status >= 500) this.log.error({ correlationId, err: (err as Error)?.stack ?? String(err) });
    res.status(status).json({ ...body, correlationId });
  }
}
