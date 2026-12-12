import React, { useCallback, useEffect, useState } from 'react';
import {
  createPromo,
  listPromos,
  setPromoActive,
  type AdminIdentity,
  type AdminPromo,
  type MarketRow,
  type PromoDraft,
  type PromoState,
} from '../../../lib/adminApi';
import { formatUgx } from '../../../lib/currency';
import { Badge, Button, Empty, Field, Loading, Page, Panel, Segmented, Table, Td, Th, cx, formatDate, inputClass, type Tone } from '../ui';

const STATE: Record<PromoState, { label: string; tone: Tone }> = {
  live: { label: 'Live', tone: 'green' },
  scheduled: { label: 'Scheduled', tone: 'blue' },
  paused: { label: 'Paused', tone: 'gold' },
  expired: { label: 'Ended', tone: 'muted' },
  exhausted: { label: 'Used up', tone: 'muted' },
};

function describe(promo: Pick<AdminPromo, 'kind' | 'value' | 'maxDiscount' | 'minSubtotal'>) {
  const off = promo.kind === 'percent' ? `${promo.value}% off` : `${formatUgx(promo.value)} off`;
  const parts = [off];
  if (promo.kind === 'percent' && promo.maxDiscount) parts.push(`up to ${formatUgx(promo.maxDiscount)}`);
  if (promo.minSubtotal > 0) parts.push(`on baskets from ${formatUgx(promo.minSubtotal)}`);
  return parts.join(', ');
}

export default function PromotionsPanel({
  admin,
  markets,
  activeMarket,
  flash,
  fail,
}: {
  admin: AdminIdentity;
  markets: MarketRow[];
  activeMarket: number | null;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [promos, setPromos] = useState<AdminPromo[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'current' | 'past'>('current');
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const result = await listPromos();
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setPromos(result.data);
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (promo: AdminPromo) => {
    setBusyId(promo.id);
    const result = await setPromoActive(promo.id, !promo.active);
    setBusyId(null);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    flash(promo.active ? `${promo.code} is paused. Shoppers can no longer use it.` : `${promo.code} is live again.`);
    await load();
  };

  const isPast = (promo: AdminPromo) => promo.state === 'expired' || promo.state === 'exhausted';
  const shown = promos.filter((promo) => (view === 'past' ? isPast(promo) : !isPast(promo)));
  const marketName = (id: number | null) => (id == null ? 'Every market' : (markets.find((item) => item.id === id)?.name ?? `Market ${id}`));
  const ownsCode = (promo: AdminPromo) => admin.marketId == null || promo.marketId === admin.marketId;

  return (
    <Page wide>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-3">
          <Segmented
            label="Which codes"
            value={view}
            onChange={setView}
            options={[
              { value: 'current', label: 'Current', count: promos.filter((p) => !isPast(p)).length },
              { value: 'past', label: 'Ended', count: promos.filter(isPast).length },
            ]}
          />
          <Panel flush title="Promo codes" meta="Checked again at checkout, so a paused code stops working at once.">
            {loading ? (
              <Loading />
            ) : shown.length === 0 ? (
              <Empty title={view === 'past' ? 'No ended codes' : 'No codes running'} body={view === 'past' ? undefined : 'Create one to give shoppers a discount at checkout.'} />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Code</Th>
                    <Th className="hidden md:table-cell">Applies</Th>
                    <Th align="right">Used</Th>
                    <Th className="hidden sm:table-cell">Ends</Th>
                    <Th className="w-0" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((promo) => (
                    <tr key={promo.id}>
                      <Td>
                        <span className="flex items-center gap-2">
                          <span className="rounded-[4px] border border-dashed border-ink/30 bg-paper px-1.5 py-0.5 font-mono text-[12.5px] font-semibold tracking-wide text-ink">
                            {promo.code}
                          </span>
                          <Badge tone={STATE[promo.state].tone}>{STATE[promo.state].label}</Badge>
                        </span>
                        <span className="mt-1 block text-[12px] text-muted-foreground md:hidden">{describe(promo)}</span>
                        {promo.description && <span className="mt-1 block text-[12px] text-muted-foreground">{promo.description}</span>}
                      </Td>
                      <Td className="hidden md:table-cell">
                        <span className="block text-[13px]">{describe(promo)}</span>
                        <span className="block text-[12px] text-muted-foreground">
                          {marketName(promo.marketId)}
                          {promo.perCustomerLimit ? ` · ${promo.perCustomerLimit} per customer` : ''}
                        </span>
                      </Td>
                      <Td align="right">
                        {promo.usedCount}
                        <span className="text-muted-foreground">{promo.usageLimit ? ` / ${promo.usageLimit}` : ''}</span>
                      </Td>
                      <Td className="hidden whitespace-nowrap text-[12.5px] text-muted-foreground sm:table-cell">
                        {promo.endsAt ? formatDate(promo.endsAt) : 'No end date'}
                      </Td>
                      <Td align="right">
                        {ownsCode(promo) && !isPast(promo) && (
                          <Button size="sm" variant="ghost" disabled={busyId === promo.id} onClick={() => toggle(promo)}>
                            {promo.active ? 'Pause' : 'Resume'}
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>

        <NewPromo
          isPlatform={admin.marketId == null}
          markets={markets}
          activeMarket={activeMarket}
          onCreated={async (code) => {
            flash(`${code} is live.`);
            setView('current');
            await load();
          }}
          fail={fail}
        />
      </div>
    </Page>
  );
}

function NewPromo({
  isPlatform,
  markets,
  activeMarket,
  onCreated,
  fail,
}: {
  isPlatform: boolean;
  markets: MarketRow[];
  activeMarket: number | null;
  onCreated: (code: string) => Promise<void>;
  fail: (m: string) => void;
}) {
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'percent' | 'fixed'>('percent');
  const [value, setValue] = useState('');
  const [minSubtotal, setMinSubtotal] = useState('');
  const [maxDiscount, setMaxDiscount] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [perCustomer, setPerCustomer] = useState('1');
  const [endsAt, setEndsAt] = useState('');
  const [market, setMarket] = useState(activeMarket != null ? String(activeMarket) : '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const amount = Math.round(Number(value));
  const valid = /^[A-Za-z0-9-]{3,32}$/.test(code.trim()) && amount > 0 && (kind === 'fixed' || amount <= 100);
  const optional = (text: string) => (text.trim() === '' ? null : Math.round(Number(text)));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return setProblem('A code of 3 to 32 letters, numbers or dashes, and a discount, are needed.');
    setBusy(true);
    setProblem(null);
    const draft: PromoDraft = {
      code: code.trim().toUpperCase(),
      description: description.trim() || undefined,
      kind,
      value: amount,
      minSubtotal: optional(minSubtotal) ?? 0,
      maxDiscount: kind === 'percent' ? optional(maxDiscount) : null,
      usageLimit: optional(usageLimit),
      perCustomerLimit: optional(perCustomer),
      endsAt: endsAt ? `${endsAt} 23:59:59` : null,
      ...(isPlatform ? { marketId: market === '' ? null : Number(market) } : {}),
    };
    const result = await createPromo(draft);
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return setProblem(result.error);
    setCode('');
    setDescription('');
    setValue('');
    setMinSubtotal('');
    setMaxDiscount('');
    setUsageLimit('');
    setEndsAt('');
    await onCreated(result.data.code);
  };

  const preview = valid
    ? describe({ kind, value: amount, maxDiscount: optional(maxDiscount), minSubtotal: optional(minSubtotal) ?? 0 })
    : null;

  return (
    <Panel title="New code" className="h-fit">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Code" hint="What shoppers type at checkout.">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
            placeholder="MARKET20"
            className={cx(inputClass, 'font-mono uppercase tracking-wide')}
          />
        </Field>
        <Field label="Shown to shoppers" hint="Optional.">
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="20% off large baskets this week" className={inputClass} />
        </Field>
        <div className="grid grid-cols-[1fr_1fr] gap-3">
          <Field label="Discount">
            <select value={kind} onChange={(e) => setKind(e.target.value as 'percent' | 'fixed')} className={inputClass}>
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed amount</option>
            </select>
          </Field>
          <Field label={kind === 'percent' ? 'Percent' : 'Shillings'}>
            <input type="number" inputMode="numeric" min={1} max={kind === 'percent' ? 100 : undefined} value={value} onChange={(e) => setValue(e.target.value)} className={cx(inputClass, 'tabular-nums')} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Min. basket (USh)">
            <input type="number" inputMode="numeric" min={0} value={minSubtotal} onChange={(e) => setMinSubtotal(e.target.value)} placeholder="0" className={cx(inputClass, 'tabular-nums')} />
          </Field>
          {kind === 'percent' && (
            <Field label="Cap (USh)">
              <input type="number" inputMode="numeric" min={1} value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} placeholder="No cap" className={cx(inputClass, 'tabular-nums')} />
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Total uses">
            <input type="number" inputMode="numeric" min={1} value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} placeholder="Unlimited" className={cx(inputClass, 'tabular-nums')} />
          </Field>
          <Field label="Per customer">
            <input type="number" inputMode="numeric" min={1} max={100} value={perCustomer} onChange={(e) => setPerCustomer(e.target.value)} placeholder="Unlimited" className={cx(inputClass, 'tabular-nums')} />
          </Field>
        </div>
        <Field label="Last day" hint="Optional. The code stops at the end of this day.">
          <input type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={inputClass} />
        </Field>
        {isPlatform && (
          <Field label="Where it works">
            <select value={market} onChange={(e) => setMarket(e.target.value)} className={inputClass}>
              <option value="">Every market (platform pays)</option>
              {markets.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {item.name} only
                </option>
              ))}
            </select>
          </Field>
        )}
        {preview && (
          <p className="rounded-md border border-line bg-paper/70 px-3 py-2 text-[12.5px] text-muted-foreground">
            <span className="font-mono font-semibold text-ink">{code.toUpperCase()}</span> gives {preview}.
          </p>
        )}
        {problem && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">{problem}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {busy ? 'Creating…' : 'Create code'}
        </Button>
      </form>
    </Panel>
  );
}
