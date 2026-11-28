import Decimal from 'decimal.js';
import { z } from 'zod';

/** Decimal type for all money/quantity math. Never use JS number for money (brief rule 7). */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;

const DEC_RE = /^-?\d+(\.\d+)?$/;

/** Decimal on the wire: a string, never a number. */
export const decimalStr = (scale = 4) =>
  z
    .string()
    .trim()
    .regex(DEC_RE, 'Enter a number')
    .refine((v) => (v.split('.')[1]?.length ?? 0) <= scale, `At most ${scale} decimal places`);

export function round(v: Decimal.Value, scale = 2): Decimal {
  return new Dec(v).toDecimalPlaces(scale, Decimal.ROUND_HALF_UP);
}

/** Group an integer string the Indian way (12,34,567) or internationally (1,234,567). */
function group(int: string, style: 'indian' | 'intl'): string {
  if (style === 'intl' || int.length <= 3) return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

/** Format a decimal string for display without converting to float. */
export function formatAmount(
  value: string | null | undefined,
  opts: { scale?: number; style?: 'indian' | 'intl' } = {},
): string {
  if (value == null || value === '') return '';
  const scale = opts.scale ?? 2;
  const fixed = round(value, scale).toFixed(scale);
  const neg = fixed.startsWith('-');
  const [int = '0', frac] = (neg ? fixed.slice(1) : fixed).split('.');
  const out = group(int, opts.style ?? 'indian') + (frac ? `.${frac}` : '');
  return neg ? `-${out}` : out;
}
