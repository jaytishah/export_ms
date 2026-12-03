'use client';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Bell, LogOut, Search, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ViewTransition, useEffect, useRef, useState } from 'react';
import { APP_NAME, MASTERS, masterSpec } from '@jahaaz/shared';
import { ApiError, api, qs } from '@/lib/api';
import { useHideOnScroll } from '@/lib/hide-on-scroll';
import { ADMIN, ALL_PAGES, TABS, activeNav, tabHref, visibleItems } from '@/lib/nav';
import { useMe } from '@/lib/providers';
import { fmtDateTime } from '@/lib/format';
import { HeaderMenu, MenuLink } from './menu';
import { Badge, Spinner, cx } from './ui';

interface Notification { id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const me = useMe();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const hideHeader = useHideOnScroll();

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

  const permissions = me.data.permissions;
  const active = activeNav(path);
  const tabs = TABS.filter((t) => tabHref(t, permissions));
  const subTabs = active.tab ? visibleItems(active.tab.items, permissions) : [];
  const name = me.data.user.name;

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
      {/* One header straight before <main>: the print view hides it with header:has(+ main#main). */}
      {/* Phones: slides away on scroll down, back on scroll up. Pinned on wide screens, with focus inside, and under reduced motion. */}
      <header className={cx('sticky top-0 z-20 border-b border-line bg-white transition-[translate] duration-200 ease-out lg:translate-y-0 focus-within:translate-y-0 motion-reduce:translate-y-0',
        hideHeader && '-translate-y-full')}>
        <div className="flex flex-wrap items-center gap-x-5 px-4">
          <Link href="/" className="flex h-12 min-w-0 shrink-0 flex-col justify-center lg:h-14">
            <span className="flex items-center gap-2 text-[15px] leading-tight font-semibold tracking-tight">
              <span aria-hidden className="inline-block size-2.5 rotate-45 bg-accent-700" />{APP_NAME}
            </span>
            <span className="max-w-40 truncate pl-[18px] text-[11px] leading-tight text-muted">{me.data.tenant?.name}</span>
          </Link>
          <nav aria-label="Main" className="order-last -mx-4 flex basis-full overflow-x-auto px-2 [scrollbar-width:none] lg:order-none lg:mx-0 lg:basis-auto lg:px-0">
            <TabLink href="/" active={path === '/'}>Home</TabLink>
            {tabs.map((t) => <TabLink key={t.label} href={tabHref(t, permissions)!} active={t === active.tab}>{t.label}</TabLink>)}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <button
              onClick={() => setPaletteOpen(true)}
              className="mr-1 flex h-8 items-center gap-2 rounded-md border border-line bg-paper px-2 text-[13px] text-muted transition-colors hover:border-navy-300 hover:text-ink sm:w-56 sm:px-2.5"
              aria-label="Search records"
            >
              <Search className="size-3.5 shrink-0" aria-hidden />
              <span className="hidden sm:inline">Search records</span>
              <kbd className="ml-auto hidden rounded border border-line bg-white px-1 font-mono text-[10px] sm:inline">Ctrl K</kbd>
            </button>
            <NotificationBell />
            <HeaderMenu label="Admin and settings" trigger={<Settings className="size-4" aria-hidden />} active={active.admin}>
              {visibleItems(ADMIN, permissions).map((i) => <MenuLink key={i.href} href={i.href} current={i === active.item}>{i.label}</MenuLink>)}
            </HeaderMenu>
            <HeaderMenu label={name} trigger={<span aria-hidden className="grid size-7 place-items-center rounded-full bg-accent-700 text-[11px] font-semibold text-white">{initials(name)}</span>}>
              <div className="border-b border-line px-2.5 py-2">
                <div className="truncate text-[13px] font-medium">{name}</div>
                <div className="truncate text-xs text-muted">{me.data.tenant?.name}</div>
              </div>
              <button
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] text-ink transition-colors hover:bg-navy-100"
                onClick={async () => {
                  await api('/v1/auth/logout', { method: 'POST' });
                  window.location.href = '/login';
                }}
              >
                <LogOut className="size-3.5 text-muted" aria-hidden /> Sign out
              </button>
            </HeaderMenu>
          </div>
        </div>
        {subTabs.length > 0 && (
          <nav aria-label="Section" className="flex overflow-x-auto border-t border-line px-2 [scrollbar-width:none] lg:px-3">
            {subTabs.map((i) => <TabLink key={i.href} href={i.href} active={i === active.item} small>{i.label}</TabLink>)}
          </nav>
        )}
      </header>
      <main id="main" className="mx-auto w-full max-w-[1560px] p-4 sm:p-5">
        {/* Keyed on the path so each navigation is an exit + enter pair; a layout-level transition alone never fires them. */}
        <ViewTransition key={path} enter="page-enter" exit="page-exit" default="none"><div>{children}</div></ViewTransition>
      </main>
      <TopProgress />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

/** A thin bar along the top while a page's data loads for the first time. Refetches and polling never show it; fast loads (<150ms) never flash it. */
function TopProgress() {
  const loading = useIsFetching({ predicate: (q) => q.state.data === undefined }) > 0;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!loading) { setShown(false); return; }
    const t = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(t);
  }, [loading]);
  return (
    <div data-testid="top-progress" aria-hidden className={cx('pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden', !shown && 'hidden')}>
      <div className="h-full w-2/5 animate-progress bg-accent-700" />
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** A tab or sub-tab: muted until hovered, underlined in the accent when it is the current page. */
function TabLink({ href, active, small, children }: { href: string; active: boolean; small?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLAnchorElement>(null);
  // On phones the rows scroll sideways; keep the current one in view.
  useEffect(() => { if (active) ref.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [active]);
  return (
    <Link ref={ref} href={href} aria-current={active ? 'page' : undefined}
      className={cx('group relative flex shrink-0 items-center px-2.5 text-[13px] whitespace-nowrap transition-colors',
        small ? 'h-10' : 'h-11 lg:h-14', active ? 'font-medium text-ink' : 'text-muted hover:text-ink')}>
      {children}
      {active
        // Same name on whichever tab is current, so the browser slides the underline from the old tab to the new one.
        ? <ViewTransition name={small ? 'subtab-underline' : 'tab-underline'} share="auto" default="none"><span aria-hidden className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-full bg-accent-700" /></ViewTransition>
        : <span aria-hidden className="absolute inset-x-2.5 bottom-0 h-0.5 rounded-full bg-navy-100 opacity-0 transition-opacity group-hover:opacity-100" />}
    </Link>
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
      <button className="relative grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-navy-100 hover:text-ink" aria-label={`Notifications, ${unread} unread`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-full bg-bad px-1 font-mono text-[10px] text-white">{unread}</span>}
      </button>
      {open && (
        <div role="region" aria-label="Notifications" className="absolute right-0 z-30 mt-1.5 w-[min(24rem,calc(100vw-2rem))] origin-top-right animate-pop-in rounded-lg border border-line bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[13px] font-semibold">
            Notifications
            {unread > 0 && (
              <button className="text-xs font-normal text-accent-700 hover:underline" onClick={async () => {
                await api('/v1/notifications/read', { method: 'POST', json: {} });
                qc.invalidateQueries({ queryKey: ['notifications'] });
              }}>Mark all as read</button>
            )}
          </div>
          <ul className="max-h-96 overflow-auto">
            {!data?.length && <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing yet. Deadline alerts and mentions appear here.</li>}
            {data?.map((n) => (
              <li key={n.id} className={cx('border-b border-line px-3 py-2 last:border-0', !n.read_at && 'bg-accent-50/50')}>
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
  const pages = ALL_PAGES.filter((p) => !p.href.includes('#'));
  return (
    <Command.Dialog open={open} onOpenChange={onOpenChange} label="Search records and pages" shouldFilter={false}
      overlayClassName="fixed inset-0 z-40 bg-navy-950/40 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
      contentClassName="fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg bg-white shadow-xl data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in">
      <Command.Input value={q} onValueChange={setQ} placeholder="Search buyers, products, ports, licences…" className="h-11 w-full border-b border-line px-4 text-sm outline-none" />
      <Command.List className="max-h-[50vh] overflow-auto p-1">
        {isFetching && <Command.Loading><div className="px-3 py-2 text-xs text-muted">Searching…</div></Command.Loading>}
        {q.length >= 2 && !isFetching && !data?.results.length && <Command.Empty className="px-3 py-6 text-center text-[13px] text-muted">No records match “{q}”.</Command.Empty>}
        {!!data?.results.length && (
          <Command.Group heading="Records" className="text-[11px] text-muted [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1">
            {data.results.map((r) => (
              <Command.Item key={`${r.entityType}:${r.entityId}`} value={`${r.entityType}:${r.entityId}`} onSelect={() => go(`/masters/${r.entityType}/${r.entityId}`)}
                className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-[13px] text-ink data-[selected=true]:bg-accent-50">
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
              <Command.Item key={p.href} value={p.href} onSelect={() => go(p.href)} className="cursor-pointer rounded px-2 py-1.5 text-[13px] text-ink data-[selected=true]:bg-accent-50">{p.label}</Command.Item>
            ))}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  );
}

export const MASTER_COUNT = Object.keys(MASTERS).length;
