import type { NextFunction, Request, Response } from 'express';

// ponytail: hand-rolled Prometheus text for request counts/latency; adopt a client library when
// we need histograms per route or process metrics.
const counts = new Map<string, number>();
let durationSum = 0;
let durationCount = 0;

function log(line: Record<string, unknown>) {
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), ...line })}\n`);
}

export const metrics = {
  middleware(req: Request, res: Response, next: NextFunction) {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const key = `method="${req.method}",status="${res.statusCode}"`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      durationSum += ms / 1000;
      durationCount++;
      if (!req.path.startsWith('/health') && process.env.NODE_ENV !== 'test') {
        const ctx = (req as Request & { ctx?: { requestId: string; tenantId?: string; userId?: string } }).ctx;
        log({ level: 'info', msg: 'http', method: req.method, path: req.path, status: res.statusCode, ms: Math.round(ms), requestId: ctx?.requestId, tenantId: ctx?.tenantId, userId: ctx?.userId });
      }
    });
    next();
  },
  render() {
    const lines = ['# TYPE http_requests_total counter'];
    for (const [k, v] of counts) lines.push(`http_requests_total{${k}} ${v}`);
    lines.push('# TYPE http_request_duration_seconds summary', `http_request_duration_seconds_sum ${durationSum}`, `http_request_duration_seconds_count ${durationCount}`);
    return `${lines.join('\n')}\n`;
  },
  log,
};
