import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  analyticsExportUrl,
  getAnalyticsOverview,
  getForecast,
  listProductPerformance,
  listRegionalDemand,
  listSalesTrend,
  type AnalyticsOverview,
  type ForecastResult,
  type ProductPerformanceRow,
  type RegionalDemandRow,
  type SalesTrendPoint,
} from '../../../lib/adminApi';
import { formatUgx } from '../../../lib/currency';
import { Badge, Empty, Figures, Loading, Page, Panel, Segmented, Table, Td, Th, cx } from '../ui';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

const PIPELINE: { value: string; label: string; tone: string }[] = [
  { value: 'pending', label: 'Waiting', tone: 'bg-brand-gold' },
  { value: 'confirmed', label: 'Confirmed', tone: 'bg-brand/60' },
  { value: 'processing', label: 'Packing', tone: 'bg-brand/80' },
  { value: 'shipped', label: 'Out for delivery', tone: 'bg-info' },
  { value: 'delivered', label: 'Delivered', tone: 'bg-brand-deep' },
  { value: 'cancelled', label: 'Cancelled', tone: 'bg-red-400' },
];

const PAYMENT_LABELS: Record<string, string> = {
  succeeded: 'Received',
  cod: 'Cash still to collect',
  pending: 'Started, not approved',
  awaiting_approval: 'Waiting for the customer to approve',
  processing: 'With the payment provider',
  failed: 'Failed',
  cancelled: 'Abandoned or replaced',
};

/** Calendar day in UTC, which is how the API stamps and buckets orders. */
function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function daysAgo(days: number) {
  return isoDay(new Date(Date.now() - (days - 1) * 86_400_000));
}

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function compactUgx(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

export default function AnalyticsPanel({ flash, fail }: { flash: (m: string) => void; fail: (m: string) => void }) {
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [trend, setTrend] = useState<SalesTrendPoint[]>([]);
  const [topProducts, setTopProducts] = useState<ProductPerformanceRow[]>([]);
  const [regions, setRegions] = useState<RegionalDemandRow[]>([]);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [synced, setSynced] = useState<Date | null>(null);

  const from = useMemo(() => daysAgo(days), [days]);
  const bucket = days > 31 ? 'week' : 'day';

  const load = useCallback(
    async (announce = false) => {
      const [o, t, p, r, f] = await Promise.all([
        getAnalyticsOverview({ from }),
        listSalesTrend({ from, bucket, limit: days > 31 ? 14 : days }),
        listProductPerformance({ from, limit: 8 }),
        listRegionalDemand({ from }),
        getForecast(),
      ]);
      setLoading(false);
      if (!o) return fail('Could not reach the service.');
      if (!o.ok) return fail(o.error);
      setOverview(o.data);
      setTrend(t?.ok ? t.data : []);
      setTopProducts(p?.ok ? p.data : []);
      setRegions(r?.ok ? r.data : []);
      if (f?.ok) setForecast(f.data);
      setSynced(new Date());
      if (announce) flash('Figures refreshed.');
    },
    [bucket, days, fail, flash, from],
  );

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const money = useMemo(() => {
    const byStatus = new Map((overview?.payments ?? []).map((row) => [row.status, row]));
    const received = byStatus.get('succeeded')?.amount ?? 0;
    const refunded = overview?.refunds.amount ?? 0;
    return {
      received,
      refunded,
      kept: received - refunded,
      cashDue: byStatus.get('cod')?.amount ?? 0,
      cashDueCount: byStatus.get('cod')?.count ?? 0,
      waiting: (byStatus.get('awaiting_approval')?.amount ?? 0) + (byStatus.get('pending')?.amount ?? 0),
    };
  }, [overview]);

  const series = useMemo(() => {
    if (bucket === 'week') {
      return [...trend].reverse().map((point) => ({ key: point.bucket, label: point.bucket.replace(/^\d{4}-/, ''), ...point }));
    }
    // Every day in the window, including the quiet ones, so the axis is time.
    const byDay = new Map(trend.map((point) => [point.bucket, point]));
    return Array.from({ length: days }, (_, index) => {
      const date = new Date(Date.now() - (days - 1 - index) * 86_400_000);
      const key = isoDay(date);
      const point = byDay.get(key);
      return { key, label: SHORT.format(date), bucket: key, orders: point?.orders ?? 0, revenue: point?.revenue ?? 0, units: point?.units ?? 0 };
    });
  }, [bucket, days, trend]);

  const restock = (forecast?.inventory ?? [])
    .filter((row) => row.daysOfCover !== null && row.daysOfCover <= 10)
    .sort((a, b) => (a.daysOfCover ?? 0) - (b.daysOfCover ?? 0))
    .slice(0, 6);

  const totals = overview?.totals;
  const pipelineTotal = (overview?.status ?? []).reduce((sum, row) => sum + row.count, 0);
  const productPeak = Math.max(...topProducts.map((row) => row.revenue), 1);

  return (
    <Page wide>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Period" value={days} onChange={setDays} options={RANGES} />
        <div className="flex items-center gap-3 text-[12px] text-muted-foreground">
          {synced && <span>Updated {synced.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>}
          <button onClick={() => load(true)} className="font-medium text-brand-deep hover:underline">
            Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <Loading label={`Adding up the last ${days} days…`} />
      ) : !overview || !totals ? (
        <Empty title="No figures yet" body="Sales appear here once an order is paid or set to cash on delivery." />
      ) : (
        <>
          <Figures
            items={[
              {
                label: 'Sales booked',
                value: formatUgx(totals.revenue),
                note: `${totals.orders} order${totals.orders === 1 ? '' : 's'} · avg ${formatUgx(totals.averageOrderValue)}`,
              },
              {
                label: 'Money kept',
                value: formatUgx(money.kept),
                tone: 'green',
                note: money.refunded > 0 ? `${formatUgx(money.received)} in, ${formatUgx(money.refunded)} refunded` : 'received, nothing refunded',
              },
              {
                label: 'Cash to collect',
                value: formatUgx(money.cashDue),
                tone: money.cashDue > 0 ? 'gold' : undefined,
                note: money.cashDueCount > 0 ? `${money.cashDueCount} cash-on-delivery order${money.cashDueCount === 1 ? '' : 's'}` : 'none outstanding',
              },
              {
                label: 'Discounts given',
                value: formatUgx(totals.discounts),
                note: `${overview.promos.reduce((sum, promo) => sum + promo.uses, 0)} code uses`,
              },
            ]}
          />

          <Panel
            title={bucket === 'week' ? 'Sales by week' : 'Sales by day'}
            meta="Orders paid or set to cash on delivery, by the day they were placed"
            actions={<ExportLinks from={from} />}
          >
            <BarChart series={series} />
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Where orders stand" meta={`${pipelineTotal} placed in this period`}>
              {pipelineTotal === 0 ? (
                <p className="text-[13px] text-muted-foreground">No orders in this period.</p>
              ) : (
                <>
                  <div className="flex h-2.5 overflow-hidden rounded-[3px] bg-paper">
                    {PIPELINE.map((stage) => {
                      const count = overview.status.find((row) => row.status === stage.value)?.count ?? 0;
                      return count > 0 ? (
                        <div key={stage.value} className={stage.tone} style={{ width: `${(count / pipelineTotal) * 100}%` }} title={`${stage.label}: ${count}`} />
                      ) : null;
                    })}
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                    {PIPELINE.map((stage) => {
                      const count = overview.status.find((row) => row.status === stage.value)?.count ?? 0;
                      return (
                        <div key={stage.value} className="flex items-center gap-2 text-[13px]">
                          <span className={cx('size-2 rounded-[2px]', stage.tone)} />
                          <dt className="flex-1 text-muted-foreground">{stage.label}</dt>
                          <dd className="tabular-nums text-ink">{count}</dd>
                        </div>
                      );
                    })}
                  </dl>
                </>
              )}
            </Panel>

            <Panel title="Payments" meta="Every payment attempt on orders in this period">
              {overview.payments.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">No payments in this period.</p>
              ) : (
                <dl className="divide-y divide-line/70 text-[13px]">
                  {overview.payments.map((row) => (
                    <div key={row.status} className="flex items-baseline justify-between gap-3 py-2 first:pt-0">
                      <dt className="text-muted-foreground">{PAYMENT_LABELS[row.status] ?? row.status}</dt>
                      <dd className="tabular-nums text-ink">
                        <span className="text-muted-foreground">{row.count} ·</span> {formatUgx(row.amount)}
                      </dd>
                    </div>
                  ))}
                  {money.refunded > 0 && (
                    <div className="flex items-baseline justify-between gap-3 py-2">
                      <dt className="text-muted-foreground">Refunded</dt>
                      <dd className="tabular-nums text-red-700">
                        <span className="text-muted-foreground">{overview.refunds.count} ·</span> −{formatUgx(money.refunded)}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel flush title="Best sellers" meta="By money taken">
              {topProducts.length === 0 ? (
                <Empty title="Nothing sold yet" />
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Product</Th>
                      <Th align="right">Sold</Th>
                      <Th align="right">Taken</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {topProducts.map((row) => (
                      <tr key={row.productId}>
                        <Td>
                          <span className="block font-medium">{row.name}</span>
                          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-paper">
                            <span className="block h-full bg-brand/70" style={{ width: `${(row.revenue / productPeak) * 100}%` }} />
                          </span>
                        </Td>
                        <Td align="right" className="text-muted-foreground">
                          {row.units} {row.unit}
                        </Td>
                        <Td align="right">{formatUgx(row.revenue)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Panel>

            <div className="space-y-5">
              <Panel flush title="Where it goes" meta="Delivery areas by money taken">
                {regions.length === 0 ? (
                  <Empty title="No deliveries yet" />
                ) : (
                  <Table>
                    <tbody>
                      {regions.slice(0, 6).map((row) => (
                        <tr key={`${row.region}-${row.district ?? ''}`}>
                          <Td>
                            <span className="block">{row.district ?? row.region}</span>
                            {row.district && <span className="block text-[12px] text-muted-foreground">{row.region}</span>}
                          </Td>
                          <Td align="right" className="text-muted-foreground">
                            {row.orders} order{row.orders === 1 ? '' : 's'}
                          </Td>
                          <Td align="right">{formatUgx(row.revenue)}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Panel>

              <Panel flush title="Will run out soon" meta="At the last 30 days' pace">
                {restock.length === 0 ? (
                  <p className="px-4 py-4 text-[13px] text-muted-foreground">Everything on the shelf lasts more than ten days.</p>
                ) : (
                  <Table>
                    <tbody>
                      {restock.map((row) => (
                        <tr key={row.productId}>
                          <Td>{row.name}</Td>
                          <Td align="right" className="text-muted-foreground">
                            {row.stock} {row.unit} left
                          </Td>
                          <Td align="right">
                            <Badge tone={(row.daysOfCover ?? 0) <= 3 ? 'red' : 'gold'}>
                              {row.daysOfCover === 0 ? 'out' : `${row.daysOfCover} days`}
                            </Badge>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Panel>
            </div>
          </div>

          {overview.promos.length > 0 && (
            <Panel flush title="Promo codes used">
              <Table>
                <thead>
                  <tr>
                    <Th>Code</Th>
                    <Th align="right">Uses</Th>
                    <Th align="right">Discount given</Th>
                  </tr>
                </thead>
                <tbody>
                  {overview.promos.map((promo) => (
                    <tr key={promo.code}>
                      <Td className="font-mono text-[12.5px]">{promo.code}</Td>
                      <Td align="right">{promo.uses}</Td>
                      <Td align="right">{formatUgx(promo.discount)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          )}
        </>
      )}
    </Page>
  );
}

function ExportLinks({ from }: { from: string }) {
  return (
    <div className="flex items-center gap-1 text-[12px]">
      <span className="mr-1 text-muted-foreground">CSV</span>
      {(['sales', 'products', 'regions'] as const).map((source) => (
        <a
          key={source}
          href={analyticsExportUrl(source, { from })}
          className="rounded-[4px] border border-line px-2 py-0.5 font-medium capitalize text-ink hover:bg-paper"
        >
          {source}
        </a>
      ))}
    </div>
  );
}

function BarChart({ series }: { series: { key: string; label: string; revenue: number; orders: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const peak = Math.max(...series.map((point) => point.revenue), 0);
  if (peak === 0) {
    return <p className="py-10 text-center text-[13px] text-muted-foreground">No paid orders in this period yet.</p>;
  }
  // Round the axis up to a tidy number so the gridlines read as amounts.
  const magnitude = 10 ** Math.floor(Math.log10(peak));
  const top = Math.ceil(peak / magnitude) * magnitude;
  const ticks = [top, top / 2, 0];
  const labelEvery = Math.ceil(series.length / 8);
  const active = hover !== null ? series[hover] : null;

  return (
    <div>
      <div className="mb-2 h-5 text-[12.5px] text-muted-foreground">
        {active ? (
          <span>
            <span className="text-ink">{active.label}</span> · {formatUgx(active.revenue)} · {active.orders} order
            {active.orders === 1 ? '' : 's'}
          </span>
        ) : (
          <span>Point at a bar for the day's figure.</span>
        )}
      </div>
      <div className="flex gap-3">
        <div className="flex h-44 flex-col justify-between pb-5 text-right text-[11px] tabular-nums text-caption">
          {ticks.map((tick) => (
            <span key={tick} className="-translate-y-1/2 leading-none first:translate-y-0 last:translate-y-0">
              {compactUgx(tick)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-39 border-t border-dashed border-line" />
          <div className="pointer-events-none absolute inset-x-0 top-[78px] border-t border-dashed border-line" />
          <div className="flex h-39 items-end gap-[3px] border-b border-line" onMouseLeave={() => setHover(null)}>
            {series.map((point, index) => (
              <button
                key={point.key}
                type="button"
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                aria-label={`${point.label}: ${formatUgx(point.revenue)}, ${point.orders} orders`}
                className="group flex h-full min-w-0 flex-1 items-end focus:outline-none"
              >
                <span
                  className={cx(
                    'block w-full rounded-t-[2px] transition-colors',
                    point.revenue === 0 ? 'bg-line/60' : hover === index ? 'bg-brand-deep' : 'bg-brand/75 group-hover:bg-brand-deep',
                  )}
                  style={{ height: point.revenue === 0 ? 2 : `${Math.max(3, (point.revenue / top) * 100)}%` }}
                />
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex gap-[3px] text-[11px] text-caption">
            {series.map((point, index) => (
              <span key={point.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">
                {index % labelEvery === 0 ? point.label : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
