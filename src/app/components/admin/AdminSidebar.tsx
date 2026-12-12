import React from 'react';
import type { MarketRow } from '../../lib/adminApi';
import { SECTIONS, type TABS, type Tab } from './tabs';
import { cx } from './ui';

/**
 * The console's rail.
 *
 * Dark olive, the brand's deepest green, so the console is unmistakably the
 * back room of the same market rather than another page of the shop. Areas are
 * grouped by when they are used — today's work first — and the market being
 * read is stated permanently at the foot, because every number on every screen
 * depends on it.
 */

/** Line art in the idiom the rest of the app uses: 1.5 stroke, round joins. */
const ICON_PATHS: Record<Tab, React.ReactNode> = {
  orders: (
    <>
      <path d="M4.5 9.5h15l-1.3 7.9a2 2 0 0 1-2 1.6H7.8a2 2 0 0 1-2-1.6z" />
      <path d="M8.5 9.5 12 4.5l3.5 5" />
    </>
  ),
  inventory: (
    <>
      <path d="M4.5 8.6 12 5.2l7.5 3.4v6.8L12 18.8l-7.5-3.4z" />
      <path d="M4.5 8.6 12 12l7.5-3.4M12 12v6.8" />
    </>
  ),
  catalogue: (
    <>
      <path d="M9.5 7h9M9.5 12h9M9.5 17h9" />
      <circle cx="5.4" cy="7" r="1.1" />
      <circle cx="5.4" cy="12" r="1.1" />
      <circle cx="5.4" cy="17" r="1.1" />
    </>
  ),
  promotions: (
    <>
      <path d="M4.5 12.3V5.5a1 1 0 0 1 1-1h6.8l7.2 7.2a1 1 0 0 1 0 1.4l-5.6 5.6a1 1 0 0 1-1.4 0z" />
      <circle cx="8.6" cy="8.6" r="1.3" />
    </>
  ),
  suppliers: (
    <>
      <path d="M3.5 7.5h10v8.5h-10z" />
      <path d="M13.5 10.5h3.6l3.4 3v2.5h-7" />
      <circle cx="7.2" cy="17.4" r="1.6" />
      <circle cx="16.8" cy="17.4" r="1.6" />
    </>
  ),
  purchaseOrders: (
    <>
      <rect x="5.5" y="4.5" width="13" height="16" rx="1.5" />
      <path d="M9 4.5V3.5h6v1M8.8 10h6.4M8.8 13.5h6.4M8.8 17h3.6" />
    </>
  ),
  analytics: (
    <>
      <path d="M4.5 19.5h15" />
      <path d="M8 19.5v-6M12 19.5V6M16 19.5v-9" />
    </>
  ),
  customers: (
    <>
      <circle cx="12" cy="9" r="3.4" />
      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  activity: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 8v4.3l2.8 1.7" />
    </>
  ),
  people: (
    <>
      <circle cx="9.5" cy="9" r="3" />
      <path d="M4 19.5a5.5 5.5 0 0 1 11 0" />
      <path d="M16.2 6.4a3 3 0 0 1 0 5.4" />
      <path d="M17.6 19.5a5.2 5.2 0 0 0-2.1-4.4" />
    </>
  ),
  markets: (
    <>
      <path d="M12 20.4s6-5.1 6-9.9a6 6 0 1 0-12 0c0 4.8 6 9.9 6 9.9z" />
      <circle cx="12" cy="10.2" r="2.1" />
    </>
  ),
  admins: (
    <>
      <rect x="4.5" y="6" width="15" height="12" rx="2" />
      <circle cx="9.6" cy="11" r="1.9" />
      <path d="M6.9 15.4a2.9 2.9 0 0 1 5.4 0" />
      <path d="M14.6 10.5h2.9M14.6 13.5h2.9" />
    </>
  ),
};

export function AreaIcon({ tab }: { tab: Tab }) {
  return (
    <svg
      className="size-[18px] shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[tab]}
    </svg>
  );
}

export type RailProps = {
  tabs: typeof TABS;
  activeTab: Tab;
  onSelectTab: (tab: Tab) => void;
  /** Counts worth a glance, such as orders waiting. */
  counts?: Partial<Record<Tab, number>>;
  isPlatform: boolean;
  marketName: string | null;
  activeMarket: number | null;
  markets: MarketRow[];
  onChooseMarket: (marketId: number | null) => void;
  /** Drawn larger for the phone drawer. */
  roomy?: boolean;
};

/** The navigation itself, shared by the desktop rail and the phone drawer. */
export function RailNav({ tabs, activeTab, onSelectTab, counts, roomy }: Pick<RailProps, 'tabs' | 'activeTab' | 'onSelectTab' | 'counts' | 'roomy'>) {
  return (
    <nav aria-label="Console areas" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
      {SECTIONS.map((section) => {
        const items = tabs.filter((tab) => tab.section === section.key);
        if (items.length === 0) return null;
        return (
          <div key={section.key} role="group" aria-label={section.label} className="mb-5 last:mb-0">
            <p className="px-2.5 pb-1.5 text-[10.5px] font-medium uppercase tracking-[0.12em] text-rail-ink/45">
              {section.label}
            </p>
            <div className="space-y-px">
              {items.map((item) => {
                const active = item.value === activeTab;
                const count = counts?.[item.value];
                return (
                  <button
                    key={item.value}
                    onClick={() => onSelectTab(item.value)}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'relative flex w-full items-center gap-2.5 rounded-[5px] px-2.5 text-left font-medium transition-colors',
                      roomy ? 'min-h-11 text-[15px]' : 'h-8 text-[13px]',
                      active
                        ? 'bg-white/[0.09] text-white'
                        : 'text-rail-ink/75 hover:bg-white/[0.05] hover:text-white',
                    )}
                  >
                    {active && <span className="absolute inset-y-1.5 left-0 w-[2px] rounded-full bg-brand-gold" aria-hidden="true" />}
                    <AreaIcon tab={item.value} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {count !== undefined && count > 0 && (
                      <span className="rounded-[4px] bg-brand-gold px-1.5 text-[11px] font-semibold leading-[18px] text-white tabular-nums">
                        {count > 99 ? '99+' : count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/** Which market every figure on screen belongs to, and the switch for the platform tier. */
export function MarketSwitch({
  isPlatform,
  marketName,
  activeMarket,
  markets,
  onChooseMarket,
}: Pick<RailProps, 'isPlatform' | 'marketName' | 'activeMarket' | 'markets' | 'onChooseMarket'>) {
  const readingLabel = isPlatform
    ? activeMarket === null
      ? 'All markets'
      : (markets.find((item) => item.id === activeMarket)?.name ?? `Market ${activeMarket}`)
    : (marketName ?? 'My market');
  const canSwitch = isPlatform && markets.length > 0;

  return (
    <div className="border-t border-white/10 px-5 py-4">
      <p className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-rail-ink/45">Reading</p>
      {canSwitch ? (
        <select
          value={activeMarket === null ? '' : String(activeMarket)}
          onChange={(event) => onChooseMarket(event.target.value === '' ? null : Number(event.target.value))}
          aria-label="Market being read"
          className="mt-1.5 h-8 w-full cursor-pointer rounded-[5px] border border-white/15 bg-white/[0.06] px-2 text-[13px] font-medium text-white outline-none focus:ring-2 focus:ring-brand-gold/50"
        >
          <option className="text-black" value="">
            All markets
          </option>
          {markets.map((item) => (
            <option key={item.id} className="text-black" value={String(item.id)}>
              {item.name}
            </option>
          ))}
        </select>
      ) : (
        <p className="mt-1 truncate text-[13px] font-medium text-white" title={readingLabel}>
          {readingLabel}
        </p>
      )}
      {isPlatform && (
        <p className="mt-1.5 text-[11px] leading-4 text-rail-ink/45">
          {activeMarket === null ? 'Figures add up every market.' : 'Figures are this market only.'}
        </p>
      )}
    </div>
  );
}

export default function AdminSidebar(props: RailProps) {
  return (
    <aside className="flex h-full w-[232px] shrink-0 flex-col bg-rail text-rail-ink">
      <div className="px-5 pb-4 pt-5">
        <p className="font-serif text-[21px] leading-6 tracking-[-0.01em] text-white">Mu Katale</p>
        <p className="mt-0.5 text-[11.5px] text-rail-ink/55">Market back office</p>
      </div>
      <RailNav {...props} />
      <MarketSwitch {...props} />
    </aside>
  );
}
