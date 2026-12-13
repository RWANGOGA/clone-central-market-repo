import React, { useCallback, useEffect, useRef, useState } from 'react';
import { listWorkers, notifyStaffSessionEnded, type WorkerRow } from '../lib/adminApi';
import {
  ORDER_STATUSES,
  assignDeliverer,
  collectCash,
  getOrder,
  listOrders,
  markPaymentReceived,
  recordRefund,
  rejectOrderLine,
  setOrderStatus,
  subscribeToOrders,
  type MoneyState,
  type OrderDetail,
  type OrderListMeta,
  type OrderRow,
  type OrderStatus,
  type RefundDraft,
} from '../lib/orderApi';
import { formatUgx } from '../lib/currency';
import {
  Badge,
  Button,
  Empty,
  Field,
  Loading,
  Note,
  Page,
  Panel,
  SearchInput,
  Segmented,
  Table,
  Td,
  Th,
  cx,
  formatAgo,
  formatDateTime,
  inputClass,
  type Tone,
} from './admin/ui';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Waiting',
  confirmed: 'Confirmed',
  processing: 'Packing',
  shipped: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const STATUS_TONE: Record<OrderStatus, Tone> = {
  pending: 'gold',
  confirmed: 'green',
  processing: 'green',
  shipped: 'blue',
  delivered: 'neutral',
  cancelled: 'muted',
};

const MONEY: Record<MoneyState, { label: string; tone: Tone }> = {
  unpaid: { label: 'Unpaid', tone: 'muted' },
  cod_due: { label: 'Cash to collect', tone: 'gold' },
  paid: { label: 'Paid', tone: 'green' },
  part_refunded: { label: 'Partly refunded', tone: 'blue' },
  refunded: { label: 'Refunded', tone: 'muted' },
  refund_due: { label: 'Refund due', tone: 'red' },
};

const PAYMENT_STATUS: Record<string, string> = {
  pending: 'Started',
  awaiting_approval: 'Waiting for approval',
  processing: 'With provider',
  succeeded: 'Received',
  failed: 'Failed',
  cancelled: 'Replaced',
  cod: 'Cash on delivery',
};

const CHANNEL: Record<string, string> = {
  mobile_money: 'Mobile money',
  wallet: 'Bank or wallet',
  card: 'Card',
  cod: 'Cash on delivery',
};

const PROVIDER: Record<string, string> = {
  mtn_momo: 'MTN MoMo',
  airtel_money: 'Airtel Money',
  utel_money: 'UTel Money',
  interoperability: 'Bank or wallet',
  cod: 'Cash',
};

/** The button wording for moving an order on, by where it is going. */
const NEXT_ACTION: Record<OrderStatus, string> = {
  pending: 'Back to waiting',
  confirmed: 'Confirm the goods',
  processing: 'Start packing',
  shipped: 'Send out for delivery',
  delivered: 'Mark delivered',
  cancelled: 'Cancel order',
};

const PAGE_SIZE = 25;

type Report = { flash: (message: string) => void; fail: (message: string) => void };

export default function OrderQueue({
  canRefund = false,
  report,
}: {
  /** Refunds are money out, so only roles with refunds.write see the form. */
  canRefund?: boolean;
  /** Kept for callers that still pass it; the queue always sits inside the console now. */
  embedded?: boolean;
  report?: Report;
}) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [meta, setMeta] = useState<OrderListMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState<string>('');
  const [region, setRegion] = useState<string>('');
  const [offset, setOffset] = useState(0);

  const [live, setLive] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const [selected, setSelected] = useState<OrderDetail | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    const result = await listOrders({
      q: debounced || undefined,
      status: status || undefined,
      region: region || undefined,
      limit: PAGE_SIZE,
      offset,
    });
    setLoading(false);
    if (!result) return setError('Could not reach the service.');
    if (!result.ok) return setError(result.error);
    setOrders(result.data.data);
    setMeta(result.data.meta);
    setError(null);
  }, [debounced, status, region, offset]);

  useEffect(() => {
    load();
  }, [load]);

  // Live feed, with polling underneath as a safety net: the stream is
  // process-local, so on several instances it adds latency rather than failing.
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const unsubscribe = subscribeToOrders(
      (event) => {
        setFresh((current) => [event.reference, ...current].slice(0, 8));
        window.setTimeout(() => setFresh((current) => current.filter((ref) => ref !== event.reference)), 8000);
        loadRef.current();
      },
      setLive,
      notifyStaffSessionEnded,
    );
    const poll = window.setInterval(() => loadRef.current(), 30_000);
    return () => {
      unsubscribe();
      window.clearInterval(poll);
    };
  }, []);

  const openOrder = async (reference: string) => {
    const result = await getOrder(reference);
    if (!result) return setError('Could not reach the service.');
    if (!result.ok) return setError(result.error);
    setSelected(result.data.data);
    setError(null);
  };

  /** Run an order action; on success show the order as the server now has it. */
  const run = async (
    action: () => Promise<{ ok: true; data: { data: OrderDetail } } | { ok: false; error: string } | null>,
    success?: string,
  ): Promise<boolean> => {
    const result = await action();
    if (!result) {
      report?.fail('Could not reach the service.');
      return false;
    }
    if (!result.ok) {
      report?.fail(result.error);
      return false;
    }
    setSelected(result.data.data);
    if (success) report?.flash(success);
    load();
    return true;
  };

  if (selected) {
    return (
      <OrderDetailView
        order={selected}
        canRefund={canRefund}
        onBack={() => {
          setSelected(null);
          load();
        }}
        onMove={(next, note) =>
          run(() => setOrderStatus(selected.reference, next, note || undefined), `${selected.reference} is ${STATUS_LABEL[next as OrderStatus]?.toLowerCase() ?? next}.`)
        }
        onCollect={() => run(() => collectCash(selected.reference), `Cash taken for ${selected.reference}.`)}
        onMarkPaid={(providerRef) => run(() => markPaymentReceived(selected.reference, providerRef), `Payment recorded for ${selected.reference}.`)}
        onRefund={(draft) => run(() => recordRefund(selected.reference, draft), `Refund of ${formatUgx(draft.amount)} recorded.`)}
        onRejectLine={(lineId, note) => run(() => rejectOrderLine(selected.reference, { lineId, note }) as never, 'Line refused. Its stock is back on the shelf.')}
        onAssigned={(assigned) =>
          setSelected((current) => (current ? { ...current, delivererId: assigned.delivererId, deliverer: assigned.deliverer ?? null } : current))
        }
        report={report}
      />
    );
  }

  return (
    <Page wide>
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Segmented
            label="Order status"
            value={status}
            onChange={(value) => {
              setStatus(value);
              setOffset(0);
            }}
            options={[{ value: '', label: 'All' }, ...ORDER_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Reference, name, phone or place" />
        </div>
        <div className="flex items-center gap-3">
          {meta && meta.regions.length > 1 && (
            <select
              value={region}
              onChange={(event) => {
                setRegion(event.target.value);
                setOffset(0);
              }}
              aria-label="Region"
              className={cx(inputClass, 'h-9 w-auto')}
            >
              <option value="">All regions</option>
              {meta.regions.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          )}
          <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground" title={live ? 'New orders appear as they arrive' : 'Checking for new orders every 30 seconds'}>
            <span className={cx('size-2 rounded-full', live ? 'bg-success' : 'bg-line')} />
            {live ? 'Live' : 'Every 30 s'}
          </span>
        </div>
      </div>

      {error && <Note tone="red">{error}</Note>}

      <Panel flush title="Orders" meta={meta ? `${meta.total.toLocaleString('en-US')} ${status ? STATUS_LABEL[status as OrderStatus].toLowerCase() : 'in all'}` : 'Loading'}>
        {loading ? (
          <Loading label="Loading orders…" />
        ) : orders.length === 0 ? (
          <Empty
            title={debounced || status || region ? 'No order matches' : 'No orders yet'}
            body={debounced || status || region ? 'Clear the search or the filters to see every order.' : 'New orders appear here the moment a customer checks out.'}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Order</Th>
                  <Th>Customer</Th>
                  <Th className="hidden lg:table-cell">Basket</Th>
                  <Th>Status</Th>
                  <Th align="right">Total</Th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    onClick={() => openOrder(order.reference)}
                    className={cx('cursor-pointer transition-colors hover:bg-paper/70', fresh.includes(order.reference) && 'bg-brand-soft/70')}
                  >
                    <Td>
                      <button
                        className="text-left focus:outline-none focus-visible:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          openOrder(order.reference);
                        }}
                      >
                        <span className="block whitespace-nowrap font-mono text-[12.5px] font-medium text-ink">{order.reference}</span>
                        <span className="block text-[12px] text-muted-foreground">{formatAgo(order.createdAt)}</span>
                      </button>
                    </Td>
                    <Td>
                      <span className="block font-medium">{order.customerName ?? 'Unknown customer'}</span>
                      <span className="block text-[12px] text-muted-foreground">
                        {[order.village, order.parish, order.district ?? order.region?.replace(' Region', '')].filter(Boolean).join(', ')}
                      </span>
                    </Td>
                    <Td className="hidden text-[12.5px] text-muted-foreground lg:table-cell">
                      {order.itemCount} line{order.itemCount === 1 ? '' : 's'}, {order.unitCount} unit{order.unitCount === 1 ? '' : 's'}
                      <span className="block text-caption">{order.deliverer ? `with ${order.deliverer}` : 'no deliverer yet'}</span>
                    </Td>
                    <Td>
                      <span className="flex flex-wrap gap-1">
                        <Badge tone={STATUS_TONE[order.status]}>{STATUS_LABEL[order.status]}</Badge>
                        <Badge tone={MONEY[order.money.state].tone}>{MONEY[order.money.state].label}</Badge>
                      </span>
                    </Td>
                    <Td align="right" className="font-medium">
                      {formatUgx(order.total)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {meta && meta.total > PAGE_SIZE && (
              <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] text-muted-foreground">
                <span className="tabular-nums">
                  {offset + 1}–{Math.min(offset + PAGE_SIZE, meta.total)} of {meta.total}
                </span>
                <span className="flex gap-1.5">
                  <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
                    Newer
                  </Button>
                  <Button size="sm" disabled={offset + PAGE_SIZE >= meta.total} onClick={() => setOffset(offset + PAGE_SIZE)}>
                    Older
                  </Button>
                </span>
              </div>
            )}
          </>
        )}
      </Panel>
    </Page>
  );
}

/* ---------- One order ---------- */

function OrderDetailView({
  order,
  canRefund,
  onBack,
  onMove,
  onCollect,
  onMarkPaid,
  onRefund,
  onRejectLine,
  onAssigned,
  report,
}: {
  order: OrderDetail;
  canRefund: boolean;
  onBack: () => void;
  onMove: (next: string, note: string) => Promise<boolean>;
  onCollect: () => Promise<boolean>;
  onMarkPaid: (providerRef?: string) => Promise<boolean>;
  onRefund: (draft: RefundDraft) => Promise<boolean>;
  onRejectLine: (lineId: number, note: string) => Promise<boolean>;
  onAssigned: (assigned: { delivererId: number | null; deliverer: string | null }) => void;
  report?: Report;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [providerRef, setProviderRef] = useState('');

  // Mobile-money and wallet prompts wait for a gateway or a staff confirmation.
  // Cash is its own collect step.
  const awaiting = order.payments.filter(
    (payment) => payment.channel !== 'cod' && ['pending', 'awaiting_approval', 'processing'].includes(payment.status),
  );
  const awaitingTotal = awaiting.reduce((sum, payment) => sum + payment.amount, 0);
  const canReject = canRefund && (order.status === 'pending' || order.status === 'confirmed');
  const address = order.shippingAddress;
  const hasPaidWay = order.money.paid > 0 || order.money.codDue > 0;

  const step = async (key: string, task: () => Promise<boolean>, after?: () => void) => {
    setBusy(key);
    const ok = await task();
    setBusy(null);
    if (ok) after?.();
  };

  // The forward step is the primary button; cancelling is set apart.
  const forward = order.nextStatuses.filter((next) => next !== 'cancelled');
  const canCancel = order.nextStatuses.includes('cancelled');

  return (
    <Page wide>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2.5">
          ← All orders
        </Button>
      </div>

      <div className="flex flex-col gap-4 rounded-md border border-line bg-white p-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[13px] text-muted-foreground">{order.reference}</p>
          <h2 className="mt-0.5 font-serif text-[26px] leading-8 text-ink">{order.customerName ?? 'Unknown customer'}</h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            <a href={`tel:${order.phone ?? ''}`} className="tabular-nums text-ink hover:underline">
              {order.phone ?? 'no phone'}
            </a>
            {address && ` · ${[address.village, address.district].filter(Boolean).join(', ')}`}
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
            <Badge tone={STATUS_TONE[order.status]}>{STATUS_LABEL[order.status]}</Badge>
            <Badge tone={MONEY[order.money.state].tone}>{MONEY[order.money.state].label}</Badge>
            <span>placed {formatDateTime(order.createdAt)}</span>
          </p>
        </div>
        <div className="shrink-0 sm:text-right">
          <p className="text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground">Order total</p>
          <p className="font-serif text-[30px] leading-9 tabular-nums text-ink">{formatUgx(order.total)}</p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          {/* What to do next, first. */}
          {order.nextStatuses.length > 0 ? (
            <Panel title="Next step" meta={nextHint(order, hasPaidWay)}>
              <div className="space-y-3">
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the timeline (optional, the customer sees it)" className={inputClass} />
                <div className="flex flex-wrap items-center gap-2">
                  {forward.map((next, index) => {
                    const blocked = (next === 'delivered' && order.money.codDue > 0) || (next === 'confirmed' && !hasPaidWay);
                    return (
                      <Button
                        key={next}
                        variant={index === 0 ? 'primary' : 'secondary'}
                        disabled={busy !== null || blocked}
                        title={blocked ? (next === 'delivered' ? 'Collect the cash first' : 'Wait for payment or cash on delivery') : undefined}
                        onClick={() => step(next, () => onMove(next, note), () => setNote(''))}
                      >
                        {busy === next ? 'Saving…' : NEXT_ACTION[next]}
                      </Button>
                    );
                  })}
                  {canCancel && (
                    <Button variant="quiet-danger" className="ml-auto" disabled={busy !== null} onClick={() => step('cancelled', () => onMove('cancelled', note), () => setNote(''))}>
                      {busy === 'cancelled' ? 'Cancelling…' : 'Cancel order'}
                    </Button>
                  )}
                </div>
              </div>
            </Panel>
          ) : (
            <Note>This order is {STATUS_LABEL[order.status].toLowerCase()} and cannot move any further.</Note>
          )}

          <Panel flush title="Basket" meta={`${order.items.length} line${order.items.length === 1 ? '' : 's'}`}>
            <Table>
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th align="right">Qty</Th>
                  <Th align="right">Price</Th>
                  <Th align="right">Line</Th>
                  {canReject && <Th className="w-0" />}
                </tr>
              </thead>
              <tbody>
                {order.items.map((item) =>
                  item.lineStatus === 'rejected' ? (
                    <tr key={item.id} className="bg-paper/50">
                      <Td>
                        <span className="block text-muted-foreground line-through">{item.name}</span>
                        <span className="block text-[12px] text-red-700">Refused{item.rejectionNote ? `: ${item.rejectionNote}` : ''}</span>
                      </Td>
                      <Td align="right" className="text-muted-foreground line-through">
                        {item.quantity}
                      </Td>
                      <Td align="right" className="text-muted-foreground line-through">
                        {formatUgx(item.priceValue)}
                      </Td>
                      <Td align="right" className="text-muted-foreground line-through">
                        {formatUgx(item.lineTotal)}
                      </Td>
                      {canReject && <Td />}
                    </tr>
                  ) : (
                    <tr key={item.id}>
                      <Td className="font-medium">{item.name}</Td>
                      <Td align="right">{item.quantity}</Td>
                      <Td align="right" className="text-muted-foreground">
                        {formatUgx(item.priceValue)}
                      </Td>
                      <Td align="right">{formatUgx(item.lineTotal)}</Td>
                      {canReject && (
                        <Td align="right">
                          <LineReject itemName={item.name} busy={busy !== null} onSubmit={(text) => onRejectLine(item.id, text)} />
                        </Td>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            </Table>
            <dl className="space-y-1 border-t border-line px-4 py-3 text-[13px]">
              <Sum label="Subtotal" value={formatUgx(order.subtotal)} />
              {order.discount > 0 && <Sum label={`Discount${order.promoCode ? ` (${order.promoCode})` : ''}`} value={`−${formatUgx(order.discount)}`} />}
              <Sum label="Delivery" value={order.shipping === 0 ? 'Free' : formatUgx(order.shipping)} />
              {order.tax > 0 && <Sum label="Tax" value={formatUgx(order.tax)} />}
              <Sum label="Total" value={formatUgx(order.total)} strong />
            </dl>
          </Panel>

          <Panel title="Timeline">
            <ol className="relative space-y-4 border-l border-line pl-5">
              {order.timeline.map((entry) => (
                <li key={entry.id} className="relative">
                  <span className="absolute -left-[25px] top-1 size-2.5 rounded-full border-2 border-white bg-brand" />
                  <p className="text-[13px] text-ink">
                    {entry.fromStatus ? `${STATUS_LABEL[entry.fromStatus as OrderStatus] ?? entry.fromStatus} → ` : ''}
                    <span className="font-medium">{STATUS_LABEL[entry.toStatus as OrderStatus] ?? entry.toStatus}</span>
                  </p>
                  {entry.note && <p className="text-[12.5px] text-muted-foreground">“{entry.note}”</p>}
                  <p className="text-[11.5px] text-caption">
                    {entry.changedByEmail ?? 'system'} · {formatDateTime(entry.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="space-y-5">
          {address && <DeliveryPlace address={address} />}

          <Panel title="Money">
            <dl className="space-y-1 text-[13px]">
              <Sum label="Received" value={order.money.paid > 0 ? formatUgx(order.money.paid) : '—'} />
              {order.money.codDue > 0 && <Sum label="Cash to collect" value={formatUgx(order.money.codDue)} tone="gold" />}
              {order.money.refunded > 0 && (
                <>
                  <Sum label="Refunded" value={`−${formatUgx(order.money.refunded)}`} />
                  <Sum label="Kept" value={formatUgx(order.money.paid - order.money.refunded)} strong />
                </>
              )}
            </dl>

            {order.money.refundDue && (
              <div className="mt-3">
                <Note tone="red">
                  Cancelled, but {formatUgx(order.money.refundable)} has not been paid back yet.
                </Note>
              </div>
            )}

            {order.money.codDue > 0 && (
              <Button variant="primary" className="mt-3 w-full" disabled={busy !== null} onClick={() => step('collect', onCollect)}>
                {busy === 'collect' ? 'Recording…' : `Took ${formatUgx(order.money.codDue)} in cash`}
              </Button>
            )}

            {awaitingTotal > 0 && (
              <div className="mt-3 space-y-2 rounded-md border border-brand-gold/30 bg-[#faf4e8] p-3">
                <p className="text-[12.5px] leading-5 text-brand-gold-deep">
                  {formatUgx(awaitingTotal)} was requested through {[...new Set(awaiting.map((p) => PROVIDER[p.provider] ?? p.provider))].join(', ')} and has not been
                  confirmed. Check the merchant line, then record it.
                </p>
                <input value={providerRef} onChange={(e) => setProviderRef(e.target.value)} placeholder="Transaction ID (optional)" className={inputClass} />
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={busy !== null}
                  onClick={() => step('paid', () => onMarkPaid(providerRef.trim() || undefined), () => setProviderRef(''))}
                >
                  {busy === 'paid' ? 'Recording…' : `Mark ${formatUgx(awaitingTotal)} received`}
                </Button>
              </div>
            )}

            {order.payments.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.07em] text-muted-foreground">Payment attempts</p>
                <ul className="space-y-2.5">
                  {order.payments.map((payment) => (
                    <li key={payment.id} className="text-[12.5px]">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-ink">{PROVIDER[payment.provider] ?? CHANNEL[payment.channel] ?? payment.provider}</span>
                        <span className="tabular-nums text-ink">{formatUgx(payment.amount)}</span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 text-muted-foreground">
                        <span>
                          {PAYMENT_STATUS[payment.status] ?? payment.status}
                          {payment.payerPhone ? ` · ${payment.payerPhone}` : ''}
                        </span>
                        <span className="font-mono text-[11px] text-caption">{payment.reference}</span>
                      </div>
                      {payment.failureReason && payment.status !== 'succeeded' && <p className="text-[11.5px] text-red-700">{payment.failureReason}</p>}
                      {payment.settledByEmail && (
                        <p className="text-[11.5px] text-caption">
                          {payment.channel === 'cod' ? 'Cash taken by' : 'Recorded by'} {payment.settledByEmail}
                          {payment.settledAt ? `, ${formatDateTime(payment.settledAt)}` : ''}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          <DelivererCard order={order} onAssigned={onAssigned} report={report} />

          {canRefund && order.money.refundable > 0 && (
            <Panel title="Record a refund" meta={`Pay the customer back first. At most ${formatUgx(order.money.refundable)}.`}>
              <RefundForm max={order.money.refundable} busy={busy === 'refund'} onSubmit={(draft) => step('refund', () => onRefund(draft))} />
            </Panel>
          )}

          {order.refunds.length > 0 && (
            <Panel title="Refunds">
              <ul className="space-y-2.5">
                {order.refunds.map((refund) => (
                  <li key={refund.id} className="text-[12.5px]">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono text-[12px]">{refund.reference}</span>
                      <span className="tabular-nums text-red-700">−{formatUgx(refund.amount)}</span>
                    </div>
                    <p className="text-muted-foreground">{refund.reason}</p>
                    <p className="text-[11.5px] text-caption">
                      {refund.method.replace('_', ' ')} · {refund.createdByEmail ?? 'system'} · {formatDateTime(refund.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </Page>
  );
}

function nextHint(order: OrderDetail, hasPaidWay: boolean) {
  if (order.status === 'pending' && !hasPaidWay) return 'Waiting for the customer to pay or choose cash on delivery.';
  if (order.status === 'pending') return 'Check the goods are on the shelf, then confirm.';
  if (order.money.codDue > 0 && order.nextStatuses.includes('delivered')) return 'Collect the cash before marking it delivered.';
  if (order.status === 'confirmed') return 'Pack the basket.';
  if (order.status === 'processing') return 'Name a deliverer and send it out.';
  if (order.status === 'shipped') return 'Mark delivered when the customer has it.';
  return '';
}

function Sum({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'gold' }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-3', strong && 'border-t border-line pt-1.5 font-medium')}>
      <dt className={strong ? 'text-ink' : 'text-muted-foreground'}>{label}</dt>
      <dd className={cx('tabular-nums', tone === 'gold' ? 'text-brand-gold-deep' : 'text-ink', strong && 'text-[15px]')}>{value}</dd>
    </div>
  );
}

/** Refuse one line of an open order, with the reason the customer will read. */
function LineReject({ itemName, busy, onSubmit }: { itemName: string; busy: boolean; onSubmit: (note: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  if (!open) {
    return (
      <Button size="sm" variant="quiet-danger" disabled={busy} onClick={() => setOpen(true)}>
        Refuse
      </Button>
    );
  }

  return (
    <span className="flex min-w-[260px] flex-col gap-1.5 text-left">
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Why ${itemName} can't be supplied`} className={cx(inputClass, 'h-8')} autoFocus />
      <span className="flex justify-end gap-1">
        <Button size="sm" onClick={() => setOpen(false)} disabled={sending}>
          Keep
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={sending || note.trim().length < 3}
          onClick={async () => {
            setSending(true);
            const ok = await onSubmit(note.trim());
            setSending(false);
            if (ok) {
              setNote('');
              setOpen(false);
            }
          }}
        >
          {sending ? 'Refusing…' : 'Refuse line'}
        </Button>
      </span>
    </span>
  );
}

function RefundForm({ max, busy, onSubmit }: { max: number; busy: boolean; onSubmit: (draft: RefundDraft) => Promise<void> }) {
  const [amount, setAmount] = useState(String(max));
  const [method, setMethod] = useState<RefundDraft['method']>('mobile_money');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => setAmount(String(max)), [max]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const value = Number.parseInt(amount, 10);
    if (!Number.isFinite(value) || value <= 0) return setProblem('Enter an amount greater than zero.');
    if (value > max) return setProblem(`At most ${formatUgx(max)} can be refunded.`);
    if (reason.trim().length < 3) return setProblem('Say why the money is going back.');
    setProblem(null);
    await onSubmit({ amount: value, method, reason: reason.trim() });
    setReason('');
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount (USh)">
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" className={cx(inputClass, 'tabular-nums')} />
        </Field>
        <Field label="Paid back by">
          <select value={method} onChange={(e) => setMethod(e.target.value as RefundDraft['method'])} className={inputClass}>
            <option value="mobile_money">Mobile money</option>
            <option value="cash">Cash</option>
            <option value="wallet">Bank or wallet</option>
          </select>
        </Field>
      </div>
      <Field label="Reason" hint="The customer sees this on their order.">
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. tomatoes were damaged" className={inputClass} />
      </Field>
      {problem && <p className="text-[12.5px] text-red-700">{problem}</p>}
      <Button type="submit" variant="secondary" disabled={busy} className="w-full">
        {busy ? 'Recording…' : 'Record refund'}
      </Button>
    </form>
  );
}

/**
 * Who is carrying this basket. The roster offered is the order's own market:
 * handing a Kampala order to an Mbarara deliverer is refused by the server.
 */
function DelivererCard({
  order,
  onAssigned,
  report,
}: {
  order: OrderDetail;
  onAssigned: (assigned: { delivererId: number | null; deliverer: string | null }) => void;
  report?: Report;
}) {
  const [options, setOptions] = useState<WorkerRow[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listWorkers({ kind: 'deliverer', available: true, marketId: order.marketId ?? undefined }).then((result) => {
      if (!cancelled && result?.ok) setOptions(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [order.marketId]);

  const choose = async (value: string) => {
    setBusy(true);
    const result = await assignDeliverer(order.id, value === '' ? null : Number(value));
    setBusy(false);
    if (!result) return report?.fail('Could not reach the service.');
    if (!result.ok) return report?.fail(result.error);
    onAssigned({ delivererId: result.data.delivererId, deliverer: result.data.deliverer ?? null });
    report?.flash(result.data.deliverer ? `${result.data.deliverer} is carrying ${order.reference}.` : 'Deliverer cleared.');
  };

  const closed = order.status === 'delivered' || order.status === 'cancelled';
  // The current deliverer may be marked off since; keep them in the list.
  const listed = order.delivererId && !options.some((w) => w.id === order.delivererId)
    ? [{ id: order.delivererId, name: order.deliverer ?? `#${order.delivererId}`, phone: null } as unknown as WorkerRow, ...options]
    : options;

  return (
    <Panel title="Deliverer">
      {closed ? (
        <p className="text-[13px] text-muted-foreground">{order.deliverer ? `Carried by ${order.deliverer}.` : 'Nobody was named for this one.'}</p>
      ) : (
        <>
          <select value={order.delivererId == null ? '' : String(order.delivererId)} disabled={busy} onChange={(event) => choose(event.target.value)} className={inputClass}>
            <option value="">Nobody yet</option>
            {listed.map((worker) => (
              <option key={worker.id} value={String(worker.id)}>
                {worker.name}
                {worker.phone ? ` · ${worker.phone}` : ''}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-[12px] text-muted-foreground">
            {options.length === 0 ? 'Nobody on this market’s roster is available. Add a deliverer under People.' : 'Shown on the customer’s tracking page once named.'}
          </p>
        </>
      )}
    </Panel>
  );
}

/**
 * Where the basket goes, level by level, down to the village. Orders placed
 * before villages were required stop at the district; that is shown as it is
 * rather than padded.
 */
function DeliveryPlace({ address }: { address: NonNullable<OrderDetail['shippingAddress']> }) {
  const rows: [string, string | null | undefined][] = [
    ['Village', address.village],
    ['Parish', address.parish],
    ['Sub-county', address.subCounty],
    ['County', address.county],
    ['District', address.district],
    ['Region', address.region],
  ];
  const pin =
    typeof address.lat === 'number' && typeof address.lng === 'number'
      ? `https://www.openstreetmap.org/?mlat=${address.lat}&mlon=${address.lng}#map=17/${address.lat}/${address.lng}`
      : null;

  return (
    <Panel title="Deliver to" meta={address.village ? 'Traced to the village' : 'Placed before villages were required'}>
      <dl className="space-y-1 text-[13px]">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={cx('text-right', label === 'Village' ? 'font-medium text-ink' : 'text-ink')}>{value}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-3 border-t border-line pt-3 text-[13px] leading-5 text-ink">{address.address}</p>
      {pin && (
        <a href={pin} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[12.5px] font-medium text-brand hover:underline">
          Open the buyer's pin{address.accuracyM ? ` (±${Math.round(address.accuracyM)} m)` : ''} →
        </a>
      )}
    </Panel>
  );
}
