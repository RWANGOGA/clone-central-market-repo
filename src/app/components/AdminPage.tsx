import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  changePassword,
  currentAdmin,
  listMarkets,
  listNotices,
  markNoticesRead,
  signOut,
  type AdminIdentity,
  type MarketRow,
  type StaffNotice,
  onStaffSessionEnded,
} from '../lib/adminApi';
import { listOrders } from '../lib/orderApi';
import { getActiveMarket, setActiveMarket } from '../lib/activeMarket';
import AdminGate from './AdminGate';
import { markSignedIn, markSignedOut, tabSessionReady } from '../lib/tabSession';
import AdminSidebar from './admin/AdminSidebar';
import AdminMenu from './admin/AdminMenu';
import OrderQueue from './OrderQueue';
import { ROLE_LABELS, tabsFor, type Tab } from './admin/tabs';
import { Button, Field, cx, formatAgo, inputClass } from './admin/ui';
import CataloguePanel from './admin/panels/CataloguePanel';
import InventoryPanel from './admin/panels/InventoryPanel';
import AnalyticsPanel from './admin/panels/AnalyticsPanel';
import CustomersPanel from './admin/panels/CustomersPanel';
import PeoplePanel from './admin/panels/PeoplePanel';
import MarketsPanel from './admin/panels/MarketsPanel';
import AdminsPanel from './admin/panels/AdminsPanel';
import PromotionsPanel from './admin/panels/PromotionsPanel';
import SuppliersPanel from './admin/panels/SuppliersPanel';
import PurchaseOrdersPanel from './admin/panels/PurchaseOrdersPanel';
import ActivityPanel from './admin/panels/ActivityPanel';

export type { Tab } from './admin/tabs';

/** What every panel is handed to report back to the person at the desk. */
export type Report = { flash: (message: string) => void; fail: (message: string) => void };

export default function AdminPage({ onClose }: { onClose?: () => void }) {
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);
  const [checking, setChecking] = useState(true);
  const [signedOutReason, setSignedOutReason] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // A session left by closed tabs is ended before anyone is shown as signed in.
    tabSessionReady()
      .then(() => currentAdmin())
      .then((result) => {
        if (cancelled) return;
        if (result) {
          markSignedIn('staff');
          setAdmin(result);
        }
        setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Any staff call answered 401, or the live feed closed: the session is over.
  useEffect(() => {
    onStaffSessionEnded(() => {
      markSignedOut('staff');
      setAdmin((current) => {
        if (current) {
          setSignedOutReason(
            'You were signed out after 30 minutes without activity, or because the session was closed elsewhere. Sign in again to carry on.',
          );
        }
        return null;
      });
    });
    return () => onStaffSessionEnded(null);
  }, []);

  if (checking) {
    return (
      <div className="flex h-full items-center justify-center bg-paper text-[14px] text-muted-foreground">
        Checking your session…
      </div>
    );
  }

  if (!admin) {
    return (
      <AdminGate
        notice={signedOutReason}
        onSignedIn={(next) => {
          markSignedIn('staff');
          setSignedOutReason(null);
          setAdmin(next);
        }}
      />
    );
  }

  return (
    <StaffShell
      admin={admin}
      onSignOut={async (reason) => {
        if (!reason) await signOut();
        markSignedOut('staff');
        setSignedOutReason(reason ?? null);
        setAdmin(null);
      }}
      onClose={onClose}
    />
  );
}

function StaffShell({
  admin,
  onSignOut,
  onClose,
}: {
  admin: AdminIdentity;
  /** A reason means the server already ended the session (a password change). */
  onSignOut: (reason?: string) => Promise<void>;
  onClose?: () => void;
}) {
  const tabs = useMemo(() => tabsFor(admin), [admin]);
  const [tab, setTab] = useState<Tab>('orders');
  const [markets, setMarkets] = useState<MarketRow[]>([]);
  // Which market the console is reading. Null is the platform view of all of
  // them, and only a platform account can ever change it.
  const [market, setMarket] = useState<number | null>(getActiveMarket());
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: 'ok' | 'error' }[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pending, setPending] = useState(0);

  const isPlatform = admin.marketId == null;
  const marketName = isPlatform
    ? null
    : (markets.find((item) => item.id === admin.marketId)?.name ?? 'My market');

  const refreshMarkets = useCallback(() => {
    listMarkets().then((result) => {
      if (result) setMarkets(result.rows);
    });
  }, []);

  useEffect(() => {
    refreshMarkets();
  }, [refreshMarkets]);

  const chooseMarket = useCallback((value: number | null) => {
    setMarket(value);
    // The staff and order clients read this on every request, so a panel that
    // fetches later cannot slip back to another market.
    setActiveMarket(value);
  }, []);

  const toastId = useRef(0);
  const push = useCallback((text: string, tone: 'ok' | 'error') => {
    const id = ++toastId.current;
    setToasts((current) => [...current.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), tone === 'ok' ? 3800 : 6500);
  }, []);
  const report = useMemo<Report>(
    () => ({ flash: (text) => push(text, 'ok'), fail: (text) => push(text, 'error') }),
    [push],
  );

  // Orders waiting on the market, for the badge in the rail. Cheap: one row.
  useEffect(() => {
    let cancelled = false;
    const count = () =>
      listOrders({ status: 'pending', limit: 1 }).then((result) => {
        if (!cancelled && result?.ok) setPending(result.data.meta.total);
      });
    count();
    const timer = window.setInterval(count, 45_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [market]);

  const current = tabs.find((item) => item.value === tab) ?? tabs[0];
  const roleLabel = ROLE_LABELS[admin.role] ?? admin.role;
  const counts = { orders: pending };

  return (
    <div className="relative flex h-full bg-paper text-ink">
      <div className="hidden h-full lg:flex">
        <AdminSidebar
          tabs={tabs}
          activeTab={current.value}
          onSelectTab={setTab}
          counts={counts}
          isPlatform={isPlatform}
          marketName={marketName}
          activeMarket={market}
          markets={markets}
          onChooseMarket={chooseMarket}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-line bg-white">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              className="flex size-9 shrink-0 items-center justify-center rounded-md border border-line text-ink hover:bg-paper lg:hidden"
            >
              <svg width="16" height="12" viewBox="0 0 16 12" fill="none" aria-hidden="true">
                <path d="M0 1h16M0 6h16M0 11h16" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-serif text-[22px] font-medium leading-7 text-ink">{current.label}</h1>
              <p className="hidden truncate text-[12.5px] text-muted-foreground sm:block">{current.description}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <NoticesButton marketKey={market} onOpenOrders={() => setTab('orders')} />
              <AccountMenu
                admin={admin}
                roleLabel={roleLabel}
                marketName={isPlatform ? 'Platform' : marketName}
                onSignOut={onSignOut}
                onClose={onClose}
              />
            </div>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          {/* Changing market remounts the panel, so nothing cached from the
              previous market is left on screen while the new one loads. */}
          <div key={`${market ?? 'all'}-${current.value}`}>
            {current.value === 'orders' && <OrderQueue canRefund={admin.role !== 'staff'} embedded report={report} />}
            {current.value === 'catalogue' && (
              <CataloguePanel admin={admin} markets={markets} activeMarket={market} {...report} />
            )}
            {current.value === 'inventory' && <InventoryPanel {...report} />}
            {current.value === 'promotions' && (
              <PromotionsPanel admin={admin} markets={markets} activeMarket={market} {...report} />
            )}
            {current.value === 'suppliers' && <SuppliersPanel admin={admin} activeMarket={market} {...report} />}
            {current.value === 'purchaseOrders' && <PurchaseOrdersPanel {...report} />}
            {current.value === 'analytics' && <AnalyticsPanel {...report} />}
            {current.value === 'customers' && (
              <CustomersPanel canDeactivate={admin.role === 'owner' || admin.role === 'super'} {...report} />
            )}
            {current.value === 'activity' && <ActivityPanel {...report} />}
            {current.value === 'people' && <PeoplePanel marketId={market} isPlatform={isPlatform} {...report} />}
            {current.value === 'markets' && <MarketsPanel markets={markets} reload={refreshMarkets} {...report} />}
            {current.value === 'admins' && <AdminsPanel admin={admin} markets={markets} {...report} />}
          </div>
        </main>
      </div>

      <AdminMenu
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        tabs={tabs}
        counts={counts}
        activeTab={current.value}
        onSelectTab={setTab}
        adminName={admin.name}
        roleLabel={roleLabel}
        isPlatform={isPlatform}
        marketName={marketName}
        activeMarket={market}
        markets={markets}
        onChooseMarket={chooseMarket}
        onSignOut={() => onSignOut()}
        onBackToShop={onClose}
      />

      <div className="pointer-events-none absolute bottom-4 right-4 z-50 flex w-[min(380px,calc(100%-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((toast) => (
          <p
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto rounded-md border px-3.5 py-2.5 text-[13px] leading-5 shadow-[0_6px_24px_-12px_rgba(0,0,0,0.35)]',
              toast.tone === 'error' ? 'border-red-200 bg-white text-red-700' : 'border-rail bg-rail text-rail-ink',
            )}
          >
            {toast.text}
          </p>
        ))}
      </div>
    </div>
  );
}

/* ---------- Notices ---------- */

const NOTICE_TONE: Record<string, string> = {
  order: 'bg-brand',
  payment: 'bg-brand-gold',
  stock: 'bg-red-500',
  delivery: 'bg-info',
};

function NoticesButton({ marketKey, onOpenOrders }: { marketKey: number | null; onOpenOrders: () => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<StaffNotice[]>([]);
  const [unread, setUnread] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const result = await listNotices();
    if (!result?.ok) return;
    setRows(result.data.data);
    setUnread(result.data.meta.unread);
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30_000);
    return () => window.clearInterval(timer);
  }, [load, marketKey]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const readOne = async (notice: StaffNotice) => {
    if (!notice.read) {
      setRows((current) => current.map((row) => (row.id === notice.id ? { ...row, read: true } : row)));
      setUnread((count) => Math.max(0, count - 1));
      await markNoticesRead({ id: notice.id });
    }
    if (notice.type === 'order' || notice.type === 'payment') {
      onOpenOrders();
      setOpen(false);
    }
  };

  const readAll = async () => {
    setRows((current) => current.map((row) => ({ ...row, read: true })));
    setUnread(0);
    await markNoticesRead({ all: true });
  };

  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((value) => !value)}
        aria-label={unread > 0 ? `Notices, ${unread} unread` : 'Notices'}
        aria-expanded={open}
        className="relative flex size-9 items-center justify-center rounded-md border border-line text-ink hover:bg-paper"
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" strokeLinejoin="round" />
          <path d="M10 20.5a2 2 0 0 0 4 0" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full border-2 border-white bg-brand-gold px-1 text-center text-[10px] font-semibold leading-[14px] text-white tabular-nums">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-40 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-md border border-line bg-white shadow-[0_18px_40px_-18px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <p className="font-serif text-[16px] text-ink">Notices</p>
            <button
              onClick={readAll}
              disabled={unread === 0}
              className="text-[12px] font-medium text-brand-deep disabled:text-caption"
            >
              Mark all read
            </button>
          </div>
          <ul className="max-h-[420px] overflow-y-auto">
            {rows.length === 0 ? (
              <li className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                Nothing yet. New orders, payments and low stock show up here.
              </li>
            ) : (
              rows.map((notice) => (
                <li key={notice.id} className="border-b border-line/70 last:border-b-0">
                  <button
                    onClick={() => readOne(notice)}
                    className={cx('flex w-full gap-3 px-4 py-3 text-left hover:bg-paper/70', notice.read && 'opacity-60')}
                  >
                    <span
                      className={cx('mt-1.5 size-2 shrink-0 rounded-full', notice.read ? 'bg-line' : (NOTICE_TONE[notice.type] ?? 'bg-ink'))}
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-medium text-ink">{notice.title}</span>
                      <span className="mt-0.5 block text-[12.5px] leading-[18px] text-muted-foreground">{notice.message}</span>
                      <span className="mt-1 block text-[11px] text-caption">{formatAgo(notice.createdAt)}</span>
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------- Account ---------- */

function AccountMenu({
  admin,
  roleLabel,
  marketName,
  onSignOut,
  onClose,
}: {
  admin: AdminIdentity;
  roleLabel: string;
  marketName: string | null;
  onSignOut: (reason?: string) => Promise<void>;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const initials = admin.name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label="Your account"
        className="flex h-9 items-center gap-2 rounded-md border border-line pl-1 pr-2.5 hover:bg-paper"
      >
        <span className="flex size-7 items-center justify-center rounded-[4px] bg-rail text-[11px] font-semibold text-rail-ink">
          {initials}
        </span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block max-w-[140px] truncate text-[12.5px] font-medium text-ink">{admin.name}</span>
          <span className="block text-[11px] text-muted-foreground">{roleLabel}</span>
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-40 w-64 overflow-hidden rounded-md border border-line bg-white shadow-[0_18px_40px_-18px_rgba(0,0,0,0.35)]">
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-[13px] font-medium text-ink">{admin.name}</p>
            <p className="truncate text-[12px] text-muted-foreground">{admin.email}</p>
            <p className="mt-1 text-[11.5px] text-muted-foreground">
              {roleLabel}
              {marketName ? ` · ${marketName}` : ''}
            </p>
          </div>
          <div className="p-1.5">
            <MenuItem onClick={() => { setChanging(true); setOpen(false); }}>Change password</MenuItem>
            {onClose && <MenuItem onClick={onClose}>Back to the shop</MenuItem>}
            <MenuItem onClick={() => onSignOut()}>Sign out</MenuItem>
          </div>
        </div>
      )}

      {changing && (
        <PasswordDialog
          onCancel={() => setChanging(false)}
          onChanged={() => onSignOut('Password changed. Sign in again with the new one.')}
        />
      )}
    </div>
  );
}

function MenuItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="block w-full rounded-[5px] px-2.5 py-2 text-left text-[13px] text-ink hover:bg-paper">
      {children}
    </button>
  );
}

/**
 * Changing your own password signs every session out on the server, this one
 * included, so success returns the console to the sign-in gate with a reason
 * rather than leaving a screen whose next request would quietly fail.
 */
function PasswordDialog({ onCancel, onChanged }: { onCancel: () => void; onChanged: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (next.length < 10) return setProblem('Use at least 10 characters.');
    setBusy(true);
    setProblem(null);
    const result = await changePassword(current, next);
    setBusy(false);
    if (!result) return setProblem('Could not reach the service.');
    if (!result.ok) return setProblem(result.error);
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Change password">
      <form onSubmit={submit} className="w-full max-w-sm rounded-md border border-line bg-white p-5 shadow-xl">
        <p className="font-serif text-[19px] text-ink">Change your password</p>
        <p className="mt-1 text-[12.5px] text-muted-foreground">Every device signed in to this account is signed out, this one too.</p>
        <div className="mt-4 space-y-3">
          <Field label="Current password">
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} autoFocus />
          </Field>
          <Field label="New password" hint="At least 10 characters.">
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
          </Field>
        </div>
        {problem && <p className="mt-3 text-[12.5px] text-red-700">{problem}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !current || !next}>
            {busy ? 'Saving…' : 'Change password'}
          </Button>
        </div>
      </form>
    </div>
  );
}
