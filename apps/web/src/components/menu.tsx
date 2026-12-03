'use client';
import * as RDialog from '@radix-ui/react-dialog';
import Link from 'next/link';
import { useState } from 'react';
import { cx } from './ui';

/**
 * A small header dropdown. Radix Dialog, non-modal and not portalled, so it sits under its button, closes on Escape,
 * an outside click or a link click, and hands focus back to the button.
 */
export function HeaderMenu({ label, trigger, active, wide, children }: {
  label: string; trigger: React.ReactNode; active?: boolean;
  /** A panel rather than a list of links (notifications); on phones it spans the screen instead of hanging off the button. */
  wide?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <RDialog.Root modal={false} open={open} onOpenChange={setOpen}>
      <div className="relative">
        <RDialog.Trigger aria-label={label}
          className="relative grid size-8 place-items-center rounded-md text-muted transition-colors hover:bg-navy-100 hover:text-ink data-[state=open]:bg-navy-100 data-[state=open]:text-ink">
          {trigger}
          {active && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-accent-700" />}
        </RDialog.Trigger>
        <RDialog.Content aria-describedby={undefined}
          onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}
          className={cx('absolute top-full right-0 z-30 mt-1.5 origin-top-right rounded-lg border border-line bg-white shadow-lg data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in',
            wide ? 'w-[min(24rem,calc(100vw-2rem))] max-sm:fixed max-sm:inset-x-4 max-sm:top-12 max-sm:w-auto' : 'w-60 p-1')}>
          <RDialog.Title className="sr-only">{label}</RDialog.Title>
          {children}
        </RDialog.Content>
      </div>
    </RDialog.Root>
  );
}

export function MenuLink({ href, current, children }: { href: string; current?: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={current ? 'page' : undefined}
      className={cx('block rounded-md px-2.5 py-1.5 text-[13px] transition-colors hover:bg-navy-100', current ? 'font-medium text-accent-700' : 'text-ink')}>
      {children}
    </Link>
  );
}
