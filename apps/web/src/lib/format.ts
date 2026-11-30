import { formatAmount } from '@jahaaz/shared';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 24 Nov 2026 (Indian convention: day first). Date-only strings are not shifted by time zone. */
export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-');
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
  }
  const dt = typeof v === 'string' ? new Date(v) : v;
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return '';
  const dt = typeof v === 'string' ? new Date(v) : v;
  return `${fmtDate(dt)}, ${dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`;
}

export function daysUntil(v: string | Date): number {
  const dt = typeof v === 'string' ? new Date(v) : v;
  return Math.ceil((dt.getTime() - Date.now()) / 86400_000);
}

export const fmtAmount = (v: unknown, scale = 2) => (typeof v === 'string' ? formatAmount(v, { scale }) : '');

export const fmtQuantity = (value: string) => fmtAmount(value, 6).replace(/\.?0+$/, '');

/** Lower-cases a label for use mid-sentence but keeps acronyms: "LUT" stays "LUT", "Buyer address" → "buyer address". */
export const midSentence = (label: string) => label.split(' ').map((w) => (/^[A-Z0-9][A-Z0-9-]+$/.test(w) ? w : w.toLowerCase())).join(' ');
