import type { ListResponse, MeResponse } from '@jahaaz/shared';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

type Init = Omit<RequestInit, 'body'> & { json?: unknown; body?: BodyInit };

/** Same-origin call through the Next rewrite (/api → API). Errors carry server field messages. */
export async function api<T = unknown>(path: string, init: Init = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    ...rest,
    credentials: 'same-origin',
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const text = await res.text();
  const isJson = res.headers.get('content-type')?.includes('json');
  const data = text && isJson ? JSON.parse(text) : text;
  if (!res.ok) {
    const d = (isJson ? data : {}) as { code?: string; message?: string; fields?: Record<string, string> };
    throw new ApiError(res.status, d.code ?? 'error', d.message ?? `Request failed (${res.status})`, d.fields);
  }
  return data as T;
}

export type Row = Record<string, unknown> & {
  id: string;
  version: number;
  is_global?: boolean;
  archived_at?: string | null;
  _refs?: Record<string, string | null>;
  custom?: Record<string, unknown>;
};
export type { ListResponse, MeResponse };

export const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
