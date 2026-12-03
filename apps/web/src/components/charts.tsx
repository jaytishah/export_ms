'use client';
import Link from 'next/link';
import { useState } from 'react';
import { cx } from '@/components/ui';

/** Categorical slots, assigned in this fixed order and never cycled (validated set from the dataviz palette). */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

export interface Slice { label: string; value: number; color: string; href?: string }

/** Folds anything past the eighth slice into "Other" so a colour is never generated or reused. */
export function foldSlices(items: { label: string; value: number; href?: string }[]): Slice[] {
  const head = items.slice(0, 7).map((s, i) => ({ ...s, color: SERIES[i]! }));
  const rest = items.slice(7);
  if (rest.length === 1) return [...head, { ...rest[0]!, color: SERIES[7]! }];
  return rest.length ? [...head, { label: 'Other', value: rest.reduce((n, s) => n + s.value, 0), color: '#8a97a6' }] : head;
}

/**
 * Part-to-whole donut. The centre shows the total, or the hovered slice; the legend repeats every value in text,
 * so nothing is read from colour alone.
 */
export function Donut({ slices, unit, empty }: { slices: Slice[]; unit: string; empty: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = slices.reduce((n, s) => n + s.value, 0);
  const r = 52, c = 2 * Math.PI * r, gap = slices.filter((s) => s.value > 0).length > 1 ? 2 : 0;
  let offset = 0;
  const active = hover === null ? null : slices[hover];

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <div className="relative size-36 shrink-0">
        <svg viewBox="0 0 128 128" className="size-full -rotate-90" role="img" aria-label={`${total} ${unit}: ${slices.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
          <circle cx="64" cy="64" r={r} fill="none" stroke="var(--color-navy-100)" strokeWidth="14" />
          {total > 0 && slices.map((s, i) => {
            const len = (s.value / total) * c;
            const seg = (
              <circle key={s.label} cx="64" cy="64" r={r} fill="none" stroke={s.color} strokeWidth={hover === i ? 18 : 14}
                strokeDasharray={`${Math.max(len - gap, 0)} ${c}`} strokeDashoffset={-offset}
                className="cursor-pointer transition-[stroke-width,opacity] duration-150"
                opacity={hover === null || hover === i ? 1 : 0.35}
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
            );
            offset += len;
            return s.value > 0 ? seg : null;
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="tnum text-2xl font-semibold text-ink">{active ? active.value : total}</span>
          <span className="max-w-20 truncate text-[11px] text-muted">{active ? active.label : unit}</span>
        </div>
      </div>
      {total === 0 ? <p className="text-[13px] text-muted">{empty}</p> : (
        <ul className="w-full min-w-0 space-y-1.5">
          {slices.map((s, i) => {
            const body = (
              <>
                <span className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                <span className="tnum font-medium">{s.value}</span>
                <span className="tnum w-9 text-right text-muted">{Math.round((s.value / total) * 100)}%</span>
              </>
            );
            const cls = cx('flex items-center gap-2 rounded px-1.5 py-0.5 text-[12px]', hover === i && 'bg-paper');
            return (
              <li key={s.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                {s.href ? <Link href={s.href} className={cx(cls, 'hover:underline')}>{body}</Link> : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Horizontal bars on one shared scale, one row per named count; each row links to its list. */
export function BarList({ rows }: { rows: { label: string; value: number; href: string; alert?: boolean }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label}>
          <Link href={r.href} className="group grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)_2.5rem] items-center gap-3 text-[12px]">
            <span className="truncate text-muted group-hover:text-ink group-hover:underline">{r.label}</span>
            <span className="h-2 overflow-hidden rounded-full bg-navy-100">
              <span className={cx('block h-full rounded-full transition-[width] duration-500', r.alert && r.value > 0 ? 'bg-warn' : 'bg-accent-600')}
                style={{ width: `${(r.value / max) * 100}%` }} />
            </span>
            <span className={cx('tnum text-right font-medium', r.alert && r.value > 0 && 'text-warn')}>{r.value}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
