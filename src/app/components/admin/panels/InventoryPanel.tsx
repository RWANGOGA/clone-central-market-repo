import React, { useCallback, useEffect, useState } from 'react';
import {
  adjustInventory,
  listAdminProducts,
  listInventoryMovements,
  reconciliation,
  type AdminProduct,
  type InventoryAdjustment,
  type ReconciliationResult,
  type StockMovementRow,
} from '../../../lib/adminApi';
import {
  Badge,
  Button,
  Cell,
  Delta,
  Empty,
  Field,
  Figures,
  Loading,
  Page,
  Panel,
  Segmented,
  Table,
  Td,
  Th,
  formatDateTime,
  inputClass,
} from '../ui';

const REASON_LABEL: Record<string, string> = {
  opening: 'Opening count',
  sale: 'Sold',
  delivery: 'Delivered in',
  adjustment: 'Adjustment',
  waste: 'Waste',
  return: 'Returned',
  correction: 'Correction',
};

const REASON_TONE: Record<string, 'green' | 'gold' | 'red' | 'muted' | 'neutral' | 'blue'> = {
  sale: 'neutral',
  delivery: 'green',
  opening: 'muted',
  waste: 'red',
  return: 'blue',
  adjustment: 'gold',
  correction: 'gold',
};

const PAGE = 40;

export default function InventoryPanel({ flash, fail }: { flash: (m: string) => void; fail: (m: string) => void }) {
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  const [total, setTotal] = useState(0);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [health, setHealth] = useState<ReconciliationResult | null>(null);
  const [reason, setReason] = useState<string>('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [m, p, r] = await Promise.all([
      listInventoryMovements({ limit: PAGE, offset, reason: reason || undefined }),
      listAdminProducts(),
      reconciliation(),
    ]);
    setLoading(false);
    if (!m) return fail('Could not reach the service.');
    if (!m.ok) return fail(m.error);
    setMovements(m.data.data);
    setTotal(m.data.meta.total);
    if (p?.ok) setProducts(p.data.filter((item) => item.active));
    if (r?.ok) setHealth(r.data);
  }, [fail, offset, reason]);

  useEffect(() => {
    load();
  }, [load]);

  const low = health?.data.lowStock ?? [];
  const drift = health?.data.reconciliation ?? [];
  const out = products.filter((item) => item.stock === 0).length;
  const units = products.reduce((sum, item) => sum + item.stock, 0);

  return (
    <Page>
      <Figures
        items={[
          { label: 'Products on shelf', value: products.length, note: `${units.toLocaleString('en-US')} units in all` },
          { label: 'Running low', value: low.length, tone: low.length > 0 ? 'gold' : undefined, note: 'at or under the reorder level' },
          { label: 'Sold out', value: out, tone: out > 0 ? 'red' : undefined, note: out > 0 ? 'hidden from buying' : 'nothing sold out' },
          {
            label: 'Ledger',
            value: drift.length === 0 ? 'Balanced' : `${drift.length} off`,
            tone: drift.length === 0 ? 'green' : 'red',
            note: drift.length === 0 ? 'every count matches its movements' : 'a count disagrees with its movements',
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {low.length > 0 && (
            <Panel flush title="Reorder soon" meta="Products at or under their reorder level">
              <Table>
                <thead>
                  <tr>
                    <Th>Product</Th>
                    <Th align="right">Left</Th>
                    <Th align="right">Reorder at</Th>
                    <Th align="right">Suggested order</Th>
                  </tr>
                </thead>
                <tbody>
                  {low.map((item) => (
                    <tr key={item.id}>
                      <Td>
                        <Cell primary={item.name} secondary={item.price} />
                      </Td>
                      <Td align="right">
                        <Badge tone={item.stock === 0 ? 'red' : 'gold'}>
                          {item.stock} {item.unit}
                        </Badge>
                      </Td>
                      <Td align="right" className="text-muted-foreground">
                        {item.threshold} {item.unit}
                      </Td>
                      <Td align="right">{item.reorderQuantity ? `${item.reorderQuantity} ${item.unit}` : '—'}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          )}

          {drift.length > 0 && (
            <Panel flush title="Counts that disagree with the ledger" meta="A write bypassed the ledger. Correct it with an adjustment.">
              <Table>
                <thead>
                  <tr>
                    <Th>Product</Th>
                    <Th align="right">Shelf count</Th>
                    <Th align="right">Ledger total</Th>
                    <Th align="right">Difference</Th>
                  </tr>
                </thead>
                <tbody>
                  {drift.map((row) => (
                    <tr key={row.id}>
                      <Td>{row.name}</Td>
                      <Td align="right">{row.stock_column}</Td>
                      <Td align="right">{row.ledger_total}</Td>
                      <Td align="right">
                        <Delta value={row.drift} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          )}

          <Panel
            flush
            title="Ledger"
            meta={`${total.toLocaleString('en-US')} movements, newest first`}
            actions={
              <Segmented
                label="Filter by reason"
                value={reason}
                onChange={(value) => {
                  setReason(value);
                  setOffset(0);
                }}
                options={[
                  { value: '', label: 'All' },
                  { value: 'sale', label: 'Sold' },
                  { value: 'delivery', label: 'In' },
                  { value: 'waste', label: 'Waste' },
                  { value: 'correction', label: 'Fixes' },
                ]}
              />
            }
          >
            {loading ? (
              <Loading />
            ) : movements.length === 0 ? (
              <Empty title="No movements" body="Sales, deliveries and adjustments are listed here as they happen." />
            ) : (
              <>
                <Table>
                  <thead>
                    <tr>
                      <Th>Product</Th>
                      <Th>Why</Th>
                      <Th align="right">Change</Th>
                      <Th className="hidden md:table-cell">By</Th>
                      <Th align="right">When</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.map((row) => (
                      <tr key={row.id}>
                        <Td>
                          <Cell primary={row.productName ?? `#${row.productId}`} secondary={row.reference ?? row.note ?? undefined} />
                        </Td>
                        <Td>
                          <Badge tone={REASON_TONE[row.reason] ?? 'neutral'}>{REASON_LABEL[row.reason] ?? row.reason}</Badge>
                        </Td>
                        <Td align="right">
                          <Delta value={row.delta} unit={row.unit} />
                        </Td>
                        <Td className="hidden max-w-[180px] truncate text-[12.5px] text-muted-foreground md:table-cell">
                          {row.actorEmail ?? row.actorLabel ?? '—'}
                        </Td>
                        <Td align="right" className="whitespace-nowrap text-[12.5px] text-muted-foreground">
                          {formatDateTime(row.createdAt)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                {total > PAGE && (
                  <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] text-muted-foreground">
                    <span className="tabular-nums">
                      {offset + 1}–{Math.min(offset + PAGE, total)} of {total}
                    </span>
                    <span className="flex gap-1.5">
                      <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                        Newer
                      </Button>
                      <Button size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
                        Older
                      </Button>
                    </span>
                  </div>
                )}
              </>
            )}
          </Panel>
        </div>

        <AdjustForm products={products} onDone={load} flash={flash} fail={fail} />
      </div>
    </Page>
  );
}

const ADJUST_REASONS: { value: InventoryAdjustment['reason']; label: string; sign: 1 | -1 | 0 }[] = [
  { value: 'delivery', label: 'Delivered in', sign: 1 },
  { value: 'waste', label: 'Waste or spoilage', sign: -1 },
  { value: 'return', label: 'Customer return', sign: 1 },
  { value: 'correction', label: 'Recount correction', sign: 0 },
  { value: 'adjustment', label: 'Other adjustment', sign: 0 },
];

function AdjustForm({
  products,
  onDone,
  flash,
  fail,
}: {
  products: AdminProduct[];
  onDone: () => Promise<void> | void;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [productId, setProductId] = useState('');
  const [reason, setReason] = useState<InventoryAdjustment['reason']>('delivery');
  const [amount, setAmount] = useState('');
  const [direction, setDirection] = useState<1 | -1>(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const rule = ADJUST_REASONS.find((item) => item.value === reason)!;
  const sign = rule.sign === 0 ? direction : rule.sign;
  const quantity = Math.round(Number(amount));
  const product = products.find((item) => String(item.id) === productId);
  const valid = product && Number.isInteger(quantity) && quantity > 0;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid || !product) return;
    setBusy(true);
    const result = await adjustInventory(product.id, { delta: sign * quantity, reason, note: note.trim() || undefined });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setAmount('');
    setNote('');
    flash(`${result.data.name}: ${result.data.previous} → ${result.data.stock} ${result.data.unit}.`);
    await onDone();
  };

  return (
    <Panel title="Record a change" meta="Every change is a ledger line with a reason." className="h-fit lg:sticky lg:top-5">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Product">
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className={inputClass}>
            <option value="">Choose a product</option>
            {products.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} — {item.stock} {item.unit}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason">
          <select value={reason} onChange={(e) => setReason(e.target.value as InventoryAdjustment['reason'])} className={inputClass}>
            {ADJUST_REASONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
        {rule.sign === 0 && (
          <Segmented
            label="Direction"
            value={direction}
            onChange={setDirection}
            options={[
              { value: 1, label: 'Add to shelf' },
              { value: -1, label: 'Take off shelf' },
            ]}
          />
        )}
        <Field label={`Quantity${product ? ` (${product.unit})` : ''}`}>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={`${inputClass} tabular-nums`}
          />
        </Field>
        <Field label="Note" hint="Optional. Shown in the ledger.">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 3 kg bruised in the rain" className={inputClass} />
        </Field>
        {valid && product && (
          <p className="text-[12.5px] text-muted-foreground">
            {product.name} goes from <span className="tabular-nums text-ink">{product.stock}</span> to{' '}
            <span className="tabular-nums font-medium text-ink">{Math.max(0, product.stock + sign * quantity)}</span> {product.unit}.
          </p>
        )}
        <Button type="submit" variant="primary" disabled={!valid || busy} className="w-full">
          {busy ? 'Recording…' : 'Record change'}
        </Button>
      </form>
    </Panel>
  );
}
