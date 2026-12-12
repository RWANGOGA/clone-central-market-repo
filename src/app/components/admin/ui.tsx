import React from 'react';
import { parseStamp } from '../../lib/time';

/**
 * The staff console's building blocks.
 *
 * The shop is a phone-first window with rounded cards; the console is where a
 * market keeps its books, so it reads like a ledger instead: warm paper, ruled
 * tables, serif headings from the shop's own type, figures in tabular numerals
 * aligned to the right, and colour reserved for state (gold = money still owed,
 * green = settled, red = something to put right).
 *
 * Every panel builds from these so the eleven areas look like one product.
 */

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

/* ---------- Layout ---------- */

export function Page({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cx('mx-auto w-full space-y-5 px-4 py-5 sm:px-6 lg:px-8 lg:py-7', wide ? 'max-w-[1320px]' : 'max-w-[1120px]')}>
      {children}
    </div>
  );
}

/** A ruled section of a page: a heading line, then the body. */
export function Panel({
  title,
  meta,
  actions,
  children,
  flush,
  className,
}: {
  title?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** Body has no padding, for a table that runs edge to edge. */
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={cx('overflow-hidden rounded-md border border-line bg-white', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="font-serif text-[17px] font-medium leading-6 text-ink">{title}</h2>}
            {meta && <p className="text-[12px] leading-4 text-muted-foreground">{meta}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

/** A row of figures separated by rules, read left to right like a ledger head. */
export function Figures({
  items,
}: {
  items: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: Tone }[];
}) {
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-md border border-line bg-white md:grid-cols-4">
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cx(
            'min-w-0 px-4 py-3.5',
            index % 2 === 1 && 'border-l border-line',
            index >= 2 && 'border-t border-line md:border-t-0',
            index % 4 !== 0 && 'md:border-l md:border-line',
          )}
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground">{item.label}</p>
          <p
            className={cx(
              'mt-1 truncate font-serif text-[24px] leading-8 tabular-nums',
              item.tone ? TONE_TEXT[item.tone] : 'text-ink',
            )}
          >
            {item.value}
          </p>
          {item.note && <p className="mt-0.5 truncate text-[12px] text-muted-foreground">{item.note}</p>}
        </div>
      ))}
    </div>
  );
}

/* ---------- Tables ---------- */

export function Table({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className={cx('w-full border-collapse text-left text-[13px]', className)}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  align = 'left',
  className,
}: {
  children?: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cx(
        'whitespace-nowrap border-b border-line bg-paper/60 px-4 py-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground',
        align === 'right' && 'text-right',
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  align = 'left',
  className,
  colSpan,
}: {
  children?: React.ReactNode;
  align?: 'left' | 'right';
  className?: string;
  colSpan?: number;
}) {
  return (
    <td
      colSpan={colSpan}
      className={cx(
        'border-b border-line/70 px-4 py-2.5 align-top text-ink',
        align === 'right' && 'whitespace-nowrap text-right tabular-nums',
        className,
      )}
    >
      {children}
    </td>
  );
}

/** Two-line cell: the thing, then a quieter fact about it. */
export function Cell({ primary, secondary }: { primary: React.ReactNode; secondary?: React.ReactNode }) {
  return (
    <>
      <span className="block font-medium text-ink">{primary}</span>
      {secondary && <span className="block text-[12px] text-muted-foreground">{secondary}</span>}
    </>
  );
}

/* ---------- State ---------- */

export type Tone = 'neutral' | 'green' | 'gold' | 'blue' | 'red' | 'muted';

const TONE_BADGE: Record<Tone, string> = {
  neutral: 'border-line bg-paper text-ink',
  green: 'border-brand/25 bg-brand-soft text-brand-deep',
  gold: 'border-brand-gold/30 bg-[#f7efe0] text-brand-gold-deep',
  blue: 'border-info/20 bg-[#eaf1f8] text-info',
  red: 'border-red-200 bg-red-50 text-red-700',
  muted: 'border-line bg-white text-muted-foreground',
};

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink',
  green: 'text-brand-deep',
  gold: 'text-brand-gold-deep',
  blue: 'text-info',
  red: 'text-red-700',
  muted: 'text-muted-foreground',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-[4px] border px-1.5 py-[1px] text-[11px] font-medium leading-4',
        TONE_BADGE[tone],
      )}
    >
      {children}
    </span>
  );
}

/** Signed quantity in the ledger's colours: inflow green, outflow ink. */
export function Delta({ value, unit }: { value: number; unit?: string | null }) {
  return (
    <span className={cx('tabular-nums', value > 0 ? 'text-brand-deep' : value < 0 ? 'text-ink' : 'text-muted-foreground')}>
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {Math.abs(value)}
      {unit ? ` ${unit}` : ''}
    </span>
  );
}

/* ---------- Controls ---------- */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet-danger';

const BUTTON: Record<ButtonVariant, string> = {
  primary: 'border-brand bg-brand text-white hover:bg-brand-deep hover:border-brand-deep',
  secondary: 'border-line bg-white text-ink hover:bg-paper',
  ghost: 'border-transparent bg-transparent text-brand-deep hover:bg-brand-soft',
  danger: 'border-red-600 bg-red-600 text-white hover:bg-red-700',
  'quiet-danger': 'border-transparent bg-transparent text-red-700 hover:bg-red-50',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }) {
  return (
    <button
      type={props.type ?? 'button'}
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:cursor-not-allowed disabled:opacity-45',
        size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-9 px-3.5 text-[13px]',
        BUTTON[variant],
        className,
      )}
    />
  );
}

export const inputClass =
  'h-9 w-full rounded-md border border-line bg-white px-3 text-[13px] text-ink placeholder:text-caption focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:bg-paper';

/** A select sized to its content, for use inside table rows. */
export const compactSelectClass =
  'h-8 min-w-[150px] rounded-md border border-line bg-white pl-2.5 pr-7 text-[12.5px] text-ink focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:bg-paper';

export const textareaClass = inputClass.replace('h-9', 'min-h-[76px] py-2');

export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block min-w-0', className)}>
      <span className="mb-1 block text-[12px] font-medium text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** Mutually exclusive filter, drawn as one ruled control rather than loose pills. */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full shrink-0 overflow-x-auto rounded-md border border-line bg-white p-0.5">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            className={cx(
              'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[5px] px-2.5 text-[12px] font-medium transition-colors',
              active ? 'bg-rail text-rail-ink' : 'text-muted-foreground hover:text-ink',
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={cx('tabular-nums', active ? 'text-rail-ink/70' : 'text-caption')}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <svg
        className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-caption"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="6" />
        <path d="m20 20-4.2-4.2" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={cx(inputClass, 'pl-8')}
      />
    </div>
  );
}

/* ---------- Empty and loading ---------- */

export function Empty({ title, body, action }: { title: string; body?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      <p className="font-serif text-[16px] text-ink">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">{body}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 px-6 py-10 text-[13px] text-muted-foreground" role="status">
      <span className="size-1.5 animate-pulse rounded-full bg-brand" />
      {label}
    </div>
  );
}

/** A short explanatory line under a page's toolbar. */
export function Note({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'gold' | 'red' }) {
  return (
    <p
      className={cx(
        'rounded-md border px-3 py-2 text-[12.5px] leading-5',
        tone === 'gold'
          ? 'border-brand-gold/30 bg-[#faf4e8] text-brand-gold-deep'
          : tone === 'red'
            ? 'border-red-200 bg-red-50 text-red-700'
            : 'border-line bg-paper/70 text-muted-foreground',
      )}
    >
      {children}
    </p>
  );
}

/* ---------- Formatting ---------- */

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export { parseStamp };

export function formatDate(value: string | null | undefined): string {
  const date = parseStamp(value);
  return date ? DATE.format(date) : '—';
}

export function formatDateTime(value: string | null | undefined): string {
  const date = parseStamp(value);
  return date ? DATE_TIME.format(date) : '—';
}

/** "4 min ago", "3 h ago", then the date. */
export function formatAgo(value: string | null | undefined): string {
  const date = parseStamp(value);
  if (!date) return '—';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)} d ago`;
  return DATE.format(date);
}
