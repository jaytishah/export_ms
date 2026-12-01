'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import type { ShipmentListRow } from '@jahaaz/shared';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';

const DAY = 86_400_000;
const todayIst = () => new Date(new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)).getTime();

/** Where a shipment sits between its port of loading (0) and destination (1), and what to say about it. */
function position(s: ShipmentListRow): { at: number; note: string; tone: 'sea' | 'port' | 'dock' } {
  const now = todayIst();
  const etd = s.etd ? Date.parse(s.etd) : null;
  const eta = s.eta ? Date.parse(s.eta) : null;
  if (s.state === 'arrived') return { at: 1, note: 'At destination port', tone: 'port' };
  if (s.state === 'in_transit' && etd && eta && eta > etd) {
    const left = Math.round((eta - now) / DAY);
    return { at: Math.min(0.96, Math.max(0.04, (now - etd) / (eta - etd))), note: left > 0 ? `${left} days to arrival` : 'Due now', tone: 'sea' };
  }
  if (s.state === 'in_transit') return { at: 0.5, note: 'At sea', tone: 'sea' };
  const sails = etd ? Math.round((etd - now) / DAY) : null;
  return { at: 0, note: sails !== null && sails >= 0 ? `Sails in ${sails} days` : 'Being prepared', tone: 'dock' };
}

/**
 * Home's signature panel: every live shipment as a container on its lane from the port of loading to the
 * destination, placed by today's date between ETD and ETA. Delivered and closed shipments drop off the water.
 */
export function ShipmentLane() {
  const list = useQuery({ queryKey: ['shipments', '', ''], queryFn: () => api<ShipmentListRow[]>('/v1/shipments') });
  const live = (list.data ?? []).filter((s) => ['booked', 'ready', 'stuffed', 'in_transit', 'arrived'].includes(s.state))
    .sort((a, b) => (a.eta ?? '9999').localeCompare(b.eta ?? '9999'));
  if (list.isPending || !list.data) return null;

  return (
    <section aria-labelledby="lane-title" className="relative overflow-hidden rounded-xl bg-navy-950 text-white">
      {/* Faint chart grid: the panel reads as a sea chart, not a card. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{ backgroundImage: 'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)', backgroundSize: '64px 32px' }} />
      <header className="relative flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4">
        <h2 id="lane-title" className="font-display text-lg font-semibold tracking-tight">On the water</h2>
        <p className="font-mono text-[11px] tracking-[0.08em] text-navy-300 uppercase">
          {live.filter((s) => s.state === 'in_transit').length} at sea · {live.filter((s) => s.state === 'arrived').length} at port · {live.filter((s) => !['in_transit', 'arrived'].includes(s.state)).length} loading
        </p>
      </header>
      {!live.length ? (
        <p className="relative px-5 pt-3 pb-5 text-[13px] text-navy-300">Nothing at sea right now. Shipments appear here from booking until delivery.{' '}
          <Link href="/shipments" className="font-medium text-lime-400 hover:underline">Open shipments</Link></p>
      ) : (
        <ol className="relative mt-2 divide-y divide-white/5 pb-2">
          {live.slice(0, 6).map((s) => {
            const p = position(s);
            return (
              <li key={s.id}>
                <Link href={`/shipments/${s.id}`} className="group grid grid-cols-1 gap-x-5 gap-y-1.5 px-5 py-3 hover:bg-white/[0.03] focus-visible:bg-white/[0.06] focus-visible:outline-none md:grid-cols-[13rem_minmax(0,1fr)_9rem] md:items-center">
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[12px] text-white group-hover:text-lime-400">{s.number}</span>
                    <span className="block truncate text-xs text-navy-300">{s.buyerName}</span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="w-14 shrink-0 text-right font-mono text-[10px] tracking-wide text-navy-300 uppercase">Load</span>
                    <span className="relative h-6 flex-1" role="img" aria-label={`${s.number}: ${p.note}`}>
                      <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-dashed border-white/20" />
                      <span aria-hidden className="absolute top-1/2 left-0 h-px bg-lime-400/70 transition-[width] duration-700" style={{ width: `${p.at * 100}%` }} />
                      <span aria-hidden className="absolute top-1/2 right-0 size-1.5 -translate-y-1/2 rounded-full bg-white/40" />
                      {/* The container: a small box glyph riding the lane. */}
                      <span aria-hidden className={`absolute top-1/2 h-3 w-5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border transition-[left] duration-700 ${p.tone === 'port' ? 'border-teal-600 bg-teal-600' : p.tone === 'sea' ? 'border-lime-400 bg-lime-400' : 'border-navy-300 bg-navy-800'}`}
                        style={{ left: `${p.at * 100}%` }}>
                        <span className="absolute inset-y-0.5 left-1/2 w-px -translate-x-1/2 bg-navy-950/40" />
                      </span>
                    </span>
                    <span className="w-24 shrink-0 truncate font-mono text-[10px] tracking-wide text-navy-300 uppercase">{s.portOfDischarge ?? 'Destination'}</span>
                  </span>
                  <span className="text-left md:text-right">
                    <span className={`block text-[13px] font-medium ${p.tone === 'port' ? 'text-teal-600' : p.tone === 'sea' ? 'text-lime-400' : 'text-white'}`}>{p.note}</span>
                    <span className="block font-mono text-[11px] text-navy-300">{s.eta ? `ETA ${fmtDate(s.eta)}` : 'ETA not set'}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
