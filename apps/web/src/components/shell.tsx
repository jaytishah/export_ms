'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import * as RDialog from '@radix-ui/react-dialog';
import { Bell, LogOut, Menu, Search, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { APP_NAME, MASTERS, masterSpec } from '@jahaaz/shared';
import { ApiError, api, qs } from '@/lib/api';
import { NAV } from '@/lib/nav';
import { useMe } from '@/lib/providers';
import { fmtDateTime } from '@/lib/format';
import { Badge, Spinner, cx } from './ui';

interface Notification { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const me = useMe();
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const e = me.error;
    if (e instanceof ApiError && e.status === 401) router.replace(e.code === 'mfa_required' ? '/mfa' : '/login');
    else if (me.data && me.data.mfa !== 'ok') router.replace('/mfa');
  }, [me.error, me.data, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!me.data || me.data.mfa !== 'ok') return <Spinner label="Opening your workspace" />;

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
      <Sidebar permissions={me.data.permissions} className="sticky top-0 hidden lg:block" />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b border-line bg-white px-4">
          <MobileNav permissions={me.data.permissions} />
          <span className="truncate text-[13px] font-medium">{me.data.tenant?.name}</span>
          <button
            onClick={() => setPaletteOpen(true)}
            className="ml-auto flex h-8 w-72 max-w-[45vw] items-center gap-2 rounded-md border border-line bg-paper px-2.5 text-[13px] text-muted hover:border-navy-300"
            aria-label="Search records"
          >
            <Search className="size-3.5 shrink-0" aria-hidden />
            <span className="hidden sm:inline">Search records</span>
            <kbd className="ml-auto hidden rounded border border-line bg-white px-1 font-mono text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <NotificationBell />
          <span className="hidden text-[13px] text-muted md:inline">{me.data.user.name}</span>
          <button
            className="rounded p-1.5 text-muted hover:bg-navy-100"
            aria-label="Sign out"
            onClick={async () => {
              await api('/v1/auth/logout', { method: 'POST' });
              window.location.href = '/login';
            }}
          >
            <LogOut className="size-4" />
          </button>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1560px] flex-1 p-4 sm:p-5">{children}</main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

/** Same navigation in two places: a fixed column on wide screens, a drawer on phones and tablets. */
function Sidebar({ permissions, className, onNavigate }: { permissions: string[]; className?: string; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) onNavigate?.(); }}
      className={cx('h-screen w-60 shrink-0 overflow-y-auto bg-navy-900 px-2 pb-6 text-navy-100', className)}>
      <Link href="/" className="flex h-12 items-center gap-2 px-2 text-[15px] font-semibold tracking-tight text-white">
        <span aria-hidden className="inline-block size-2.5 rotate-45 bg-lime-400" />
        {APP_NAME}
      </Link>
      <Link href="/" className={cx('mb-2 block rounded px-2 py-1.5 text-[13px]', path === '/' ? 'bg-navy-700 text-white' : 'hover:bg-navy-800')}>Home</Link>
      {NAV.map((g) => {
        const built = g.items.filter((i) => i.href && (!i.perm || [i.perm].flat().every((permission) => permissions.includes(permission))));
        const later = g.items.filter((i) => !i.href);
        if (!built.length && !later.length) return null;
        return (
          <div key={g.label} className="mt-4">
            <div className="px-2 pb-1 text-[10px] font-medium tracking-[0.08em] text-navy-300 uppercase">{g.label}</div>
            {built.map((i) => {
              const active = path === i.href || path.startsWith(`${i.href}/`);
              return (
                <Link key={i.label} href={i.href!} aria-current={active ? 'page' : undefined}
                  className={cx('relative block rounded px-2 py-1 text-[13px] transition-colors',
                    active ? 'bg-navy-700 font-medium text-white before:absolute before:top-1.5 before:bottom-1.5 before:-left-2 before:w-0.5 before:rounded before:bg-lime-400' : 'text-navy-100/90 hover:bg-navy-800 hover:text-white')}>
                  {i.label}
                </Link>
              );
            })}
            {later.length > 0 && (
              // Modules not built yet stay visible as one quiet line, so the map of the product is still there.
              <p className="px-2 pt-1 text-[11px] leading-snug text-navy-300/60" title={later.map((i) => `${i.label}: stage ${i.stage}`).join(', ')}>
                Later: {later.map((i) => i.label).join(', ')}
              </p>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function MobileNav({ permissions }: { permissions: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Trigger className="rounded p-1.5 text-muted hover:bg-navy-100 lg:hidden" aria-label="Open menu"><Menu className="size-5" /></RDialog.Trigger>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-navy-950/50 lg:hidden" />
        <RDialog.Content className="fixed inset-y-0 left-0 z-50 shadow-xl lg:hidden" aria-describedby={undefined}>
          <RDialog.Title className="sr-only">Menu</RDialog.Title>
          <RDialog.Close className="absolute top-3 right-3 z-10 rounded p-1 text-navy-100 hover:bg-navy-800" aria-label="Close menu"><X className="size-4" /></RDialog.Close>
          <Sidebar permissions={permissions} onNavigate={() => setOpen(false)} />
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => api<Notification[]>('/v1/notifications') });
  useEffect(() => {
    const es = new EventSource('/api/v1/notifications/stream');
    es.onmessage = () => qc.invalidateQueries({ queryKey: ['notifications'] });
    return () => es.close();
  }, [qc]);
  const unread = data?.filter((n) => !n.read_at).length ?? 0;
  return (
    <div className="relative">
      <button className="relative rounded p-1.5 text-muted hover:bg-navy-100" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-bad px-1 font-mono text-[10px] text-white">{unread}</span>}
      </button>
      {open && (
        <div role="region" aria-label="Notifications" className="absolute right-0 z-30 mt-1 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-line bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[13px] font-semibold">
            Notifications
            {unread > 0 && (
              <button className="text-xs font-normal text-teal-700 hover:underline" onClick={async () => {
                await api('/v1/notifications/read', { method: 'POST', json: {} });
                qc.invalidateQueries({ queryKey: ['notifications'] });
              }}>Mark all as read</button>
            )}
          </div>
          <ul className="max-h-96 overflow-auto">
            {!data?.length && <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing yet. Deadline alerts and mentions appear here.</li>}
            {data?.map((n) => (
              <li key={n.id} className={cx('border-b border-line px-3 py-2 last:border-0', !n.read_at && 'bg-teal-50/50')}>
                <Link href={n.link ?? '#'} onClick={() => setOpen(false)} className="block">
                  <div className="text-[13px] font-medium">{n.title}</div>
                  {n.body && <div className="text-xs text-muted">{n.body}</div>}
                  <div className="mt-0.5 text-[11px] text-muted">{fmtDateTime(n.created_at)}</div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const { data, isFetching } = useQuery({
    queryKey: ['search', q],
    queryFn: () => api<{ results: { entityType: string; entityId: string; title: string; subtitle: string | null }[] }>(`/v1/search${qs({ q })}`),
    enabled: open && q.trim().length >= 2,
  });
  const go = (href: string) => {
    onOpenChange(false);
    setQ('');
    router.push(href);
  };
  const pages = NAV.flatMap((g) => g.items.filter((i) => i.href).map((i) => ({ label: i.label, href: i.href! })));
  return (
    <Command.Dialog open={open} onOpenChange={onOpenChange} label="Search records and pages" shouldFilter={false}
      overlayClassName="fixed inset-0 z-40 bg-navy-950/40"
      contentClassName="fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg bg-white shadow-xl">
      <Command.Input value={q} onValueChange={setQ} placeholder="Search buyers, products, ports, licences…" className="h-11 w-full border-b border-line px-4 text-sm outline-none" />
      <Command.List className="max-h-[50vh] overflow-auto p-1">
        {isFetching && <Command.Loading><div className="px-3 py-2 text-xs text-muted">Searching…</div></Command.Loading>}
        {q.length >= 2 && !isFetching && !data?.results.length && <Command.Empty className="px-3 py-6 text-center text-[13px] text-muted">No records match “{q}”.</Command.Empty>}
        {!!data?.results.length && (
          <Command.Group heading="Records" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {data.results.map((r) => (
              <Command.Item key={`${r.entityType}:${r.entityId}`} value={`${r.entityType}:${r.entityId}`} onSelect={() => go(`/masters/${r.entityType}/${r.entityId}`)}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] text-ink data-[selected=true]:bg-teal-50">
                <Badge>{masterSpec(r.entityType)?.label ?? r.entityType}</Badge>
                <span className="truncate">{r.title}</span>
                {r.subtitle && <span className="truncate text-xs text-muted">{r.subtitle}</span>}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        {q.length < 2 && (
          <Command.Group heading="Go to" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {pages.map((p) => (
              <Command.Item key={p.href} value={p.href} onSelect={() => go(p.href)} className="cursor-pointer rounded px-2 py-1.5 text-[13px] text-ink data-[selected=true]:bg-teal-50">{p.label}</Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}

export const MASTER_COUNT = Object.keys(MASTERS).length;
