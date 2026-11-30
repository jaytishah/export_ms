'use client';
import * as RDialog from '@radix-ui/react-dialog';
import clsx from 'clsx';
import { Loader2, X } from 'lucide-react';
import { forwardRef } from 'react';

export const cx = clsx;

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  busy?: boolean;
};
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button(
  { variant = 'secondary', size = 'md', busy, className, children, disabled, ...p }, ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
        variant === 'primary' && 'bg-teal-700 text-white hover:bg-teal-800',
        variant === 'secondary' && 'border border-line bg-white text-ink hover:bg-navy-100/60',
        variant === 'ghost' && 'text-muted hover:bg-navy-100/70 hover:text-ink',
        variant === 'danger' && 'bg-bad text-white hover:opacity-90',
        className,
      )}
      {...p}
    >
      {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export const inputCls =
  'h-8 rounded-md border border-line bg-white px-2.5 text-[13px] placeholder:text-navy-300 focus:border-teal-600 focus:outline-none aria-[invalid=true]:border-bad';

/** Full width unless the caller sets its own width (w-*, max-w-* or flex sizing). */
const width = (className?: string) => (/(^|\s)(w-|min-w-|flex-1)/.test(className ?? '') ? '' : 'w-full');

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cx(inputCls, width(className), className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cx(inputCls, width(className), 'h-auto min-h-20 py-1.5', className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={cx(inputCls, width(className), 'pr-7', className)} {...p} />;
});

export function Field({ label, htmlFor, error, help, required, children, className }: {
  label: string; htmlFor?: string; error?: string; help?: string; required?: boolean; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cx('flex flex-col gap-1', className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
        {label}
        {required && <span className="text-bad" aria-hidden> *</span>}
      </label>
      {children}
      {error ? (
        <p id={htmlFor ? `${htmlFor}-err` : undefined} className="text-xs text-bad" role="alert">{error}</p>
      ) : help ? (
        <p className="text-xs text-muted">{help}</p>
      ) : null}
    </div>
  );
}

const TONES = {
  neutral: 'bg-navy-100 text-navy-800',
  teal: 'bg-teal-50 text-teal-700',
  ok: 'bg-[#e4f4ea] text-ok',
  warn: 'bg-[#fbf1dd] text-warn',
  bad: 'bg-[#fbe7e4] text-bad',
  ai: 'bg-[#efebff] text-ai-500',
} as const;
export function Badge({ tone = 'neutral', children, className }: { tone?: keyof typeof TONES; children: React.ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium', TONES[tone], className)}>{children}</span>;
}

export function Card({ title, actions, children, className, flush, id }: {
  title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string;
  /** Content runs edge to edge (tables). */
  flush?: boolean; id?: string;
}) {
  return (
    <section id={id} className={cx('scroll-mt-20 overflow-hidden rounded-lg border border-line bg-white', className)}>
      {(title || actions) && (
        <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
          <h2 className="text-[13px] font-semibold">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={flush ? undefined : 'p-4'}>{children}</div>
    </section>
  );
}

export function DocField({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={cx('docfield', className)}>
      <span className="docfield-label">{label}</span>
      <div className="docfield-value" title={typeof value === 'string' ? value : undefined}>{value || '—'}</div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="max-w-md text-[13px] text-muted">{children}</div>}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-[13px] text-muted" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}…
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="rounded-md border border-bad/30 bg-[#fbe7e4] px-3 py-2 text-[13px] text-bad" role="alert">{(error as Error).message}</p>;
}

export function Dialog({ open, onOpenChange, title, children, wide }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; children: React.ReactNode; wide?: boolean;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-navy-950/40" />
        <RDialog.Content
          className={cx('fixed top-[12vh] left-1/2 z-50 w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-white shadow-xl', wide ? 'max-w-2xl' : 'max-w-md')}
          aria-describedby={undefined}
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <RDialog.Title className="text-sm font-semibold">{title}</RDialog.Title>
            <RDialog.Close className="rounded p-1 text-muted hover:bg-navy-100" aria-label="Close"><X className="size-4" /></RDialog.Close>
          </div>
          <div className="max-h-[70vh] overflow-auto p-4">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function PageHeader({ title, eyebrow, actions, children }: { title: React.ReactNode; eyebrow?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs text-muted">{eyebrow}</div>}
        <h1 className="font-display text-[22px] leading-tight font-semibold tracking-tight break-words sm:text-[26px]">{title}</h1>
        {children}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
