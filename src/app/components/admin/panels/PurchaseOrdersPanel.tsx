import React, { useCallback, useEffect, useState } from 'react';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  listAdminProducts,
  listPurchaseOrders,
  listSuppliers,
  receivePurchaseOrder,
  type AdminProduct,
  type PurchaseOrderRow,
  type PurchaseOrderStatus,
  type SupplierRow,
} from '../../../lib/adminApi';
import { formatUgx } from '../../../lib/currency';
import { Badge, Button, Cell, Empty, Field, Loading, Note, Page, Panel, Segmented, Table, Td, Th, cx, formatDate, inputClass, type Tone } from '../ui';

const STATUS: Record<PurchaseOrderStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'muted' },
  sent: { label: 'Ordered', tone: 'gold' },
  received: { label: 'Received', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};

type Line = { key: number; productId: string; quantity: string; unitPrice: string };

export default function PurchaseOrdersPanel({ flash, fail }: { flash: (m: string) => void; fail: (m: string) => void }) {
  const [orders, setOrders] = useState<PurchaseOrderRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [status, setStatus] = useState<PurchaseOrderStatus | ''>('sent');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<{ id: number; action: 'receive' | 'cancel' } | null>(null);

  const load = useCallback(async () => {
    const [o, s, p] = await Promise.all([listPurchaseOrders(status || undefined), listSuppliers(), listAdminProducts()]);
    setLoading(false);
    if (!o) return fail('Could not reach the service.');
    if (!o.ok) return fail(o.error);
    setOrders(o.data.data);
    if (s?.ok) setSuppliers(s.data.data.filter((row) => row.active));
    if (p?.ok) setProducts(p.data.filter((row) => row.active));
  }, [fail, status]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (order: PurchaseOrderRow, action: 'receive' | 'cancel') => {
    setConfirm(null);
    setBusyId(order.id);
    const result = action === 'receive' ? await receivePurchaseOrder(order.id) : await cancelPurchaseOrder(order.id);
    setBusyId(null);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    flash(
      action === 'receive'
        ? `${order.reference} received. Its goods are on the shelf and in the ledger.`
        : `${order.reference} cancelled.`,
    );
    await load();
  };

  const openValue = orders.filter((order) => order.status === 'sent').reduce((sum, order) => sum + order.totalCost, 0);

  return (
    <Page wide>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-3">
          <Segmented
            label="Status"
            value={status}
            onChange={(value) => {
              setLoading(true);
              setStatus(value);
            }}
            options={[
              { value: 'sent', label: 'Waiting to arrive' },
              { value: 'received', label: 'Received' },
              { value: 'cancelled', label: 'Cancelled' },
              { value: '', label: 'All' },
            ]}
          />
          <Panel
            flush
            title="Purchase orders"
            meta={status === 'sent' && orders.length > 0 ? `${orders.length} on the way, worth ${formatUgx(openValue)}` : `${orders.length} shown`}
          >
            {loading ? (
              <Loading />
            ) : orders.length === 0 ? (
              <Empty
                title={status === 'sent' ? 'Nothing on the way' : 'No purchase orders here'}
                body={status === 'sent' ? 'Raise an order when stock runs low. Receiving it brings the goods onto the shelf.' : undefined}
              />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Order</Th>
                    <Th>Status</Th>
                    <Th align="right">Value</Th>
                    <Th className="hidden md:table-cell">Expected</Th>
                    <Th className="w-0" />
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <Td>
                        <Cell
                          primary={<span className="font-mono text-[12.5px]">{order.reference}</span>}
                          secondary={`${order.supplierName ?? `Supplier ${order.supplierId}`} · ${order.lineCount} line${order.lineCount === 1 ? '' : 's'}`}
                        />
                        {order.note && <span className="mt-0.5 block text-[12px] italic text-muted-foreground">“{order.note}”</span>}
                      </Td>
                      <Td>
                        <Badge tone={STATUS[order.status].tone}>{STATUS[order.status].label}</Badge>
                        {order.receivedAt && <span className="mt-1 block text-[11.5px] text-muted-foreground">{formatDate(order.receivedAt)}</span>}
                      </Td>
                      <Td align="right">{formatUgx(order.totalCost)}</Td>
                      <Td className="hidden whitespace-nowrap text-[12.5px] text-muted-foreground md:table-cell">
                        {order.expectedAt ? formatDate(order.expectedAt) : `raised ${formatDate(order.createdAt)}`}
                      </Td>
                      <Td align="right" className="whitespace-nowrap">
                        {order.status === 'sent' &&
                          (confirm?.id === order.id ? (
                            <span className="inline-flex items-center gap-1">
                              <Button size="sm" variant={confirm.action === 'receive' ? 'primary' : 'danger'} onClick={() => act(order, confirm.action)}>
                                {confirm.action === 'receive' ? 'Yes, all arrived' : 'Yes, cancel'}
                              </Button>
                              <Button size="sm" onClick={() => setConfirm(null)}>
                                Back
                              </Button>
                            </span>
                          ) : (
                            <span className="inline-flex gap-1">
                              <Button size="sm" variant="ghost" disabled={busyId === order.id} onClick={() => setConfirm({ id: order.id, action: 'receive' })}>
                                Receive
                              </Button>
                              <Button size="sm" variant="quiet-danger" disabled={busyId === order.id} onClick={() => setConfirm({ id: order.id, action: 'cancel' })}>
                                Cancel
                              </Button>
                            </span>
                          ))}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>

        <NewOrder
          suppliers={suppliers}
          products={products}
          onCreated={async (reference) => {
            flash(`${reference} raised. Receive it when the goods arrive.`);
            setStatus('sent');
            await load();
          }}
          fail={fail}
        />
      </div>
    </Page>
  );
}

let lineKey = 0;
const blankLine = (): Line => ({ key: ++lineKey, productId: '', quantity: '', unitPrice: '' });

function NewOrder({
  suppliers,
  products,
  onCreated,
  fail,
}: {
  suppliers: SupplierRow[];
  products: AdminProduct[];
  onCreated: (reference: string) => Promise<void>;
  fail: (m: string) => void;
}) {
  const [supplierId, setSupplierId] = useState('');
  const [expectedAt, setExpectedAt] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const update = (key: number, change: Partial<Line>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));

  const complete = lines.filter((line) => line.productId && Number(line.quantity) > 0 && Number(line.unitPrice) >= 0 && line.unitPrice !== '');
  const total = complete.reduce((sum, line) => sum + Math.round(Number(line.quantity)) * Math.round(Number(line.unitPrice)), 0);
  const ready = supplierId !== '' && complete.length > 0 && complete.length === lines.filter((line) => line.productId).length;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready) return setProblem('Choose a supplier and give every line a product, a quantity and a cost.');
    setBusy(true);
    setProblem(null);
    const result = await createPurchaseOrder({
      supplierId: Number(supplierId),
      expectedAt: expectedAt || undefined,
      note: note.trim() || undefined,
      items: complete.map((line) => ({
        productId: Number(line.productId),
        quantity: Math.round(Number(line.quantity)),
        unitPrice: Math.round(Number(line.unitPrice)),
      })),
    });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return setProblem(result.error);
    setLines([blankLine()]);
    setNote('');
    setExpectedAt('');
    await onCreated(result.data.reference);
  };

  if (suppliers.length === 0) {
    return (
      <Panel title="Raise an order" className="h-fit">
        <Note>Add a supplier first, under Suppliers. A purchase order is always to someone.</Note>
      </Panel>
    );
  }

  return (
    <Panel title="Raise an order" meta="Nothing moves on the shelf until it is received." className="h-fit">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Supplier">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={inputClass}>
            <option value="">Choose a supplier</option>
            {suppliers.map((row) => (
              <option key={row.id} value={String(row.id)}>
                {row.name}
              </option>
            ))}
          </select>
        </Field>

        <div>
          <div className="mb-1 grid grid-cols-[minmax(0,1fr)_64px_92px_24px] gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
            <span>Product</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Cost each</span>
            <span />
          </div>
          <div className="space-y-2">
            {lines.map((line) => {
              const product = products.find((item) => String(item.id) === line.productId);
              return (
                <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_64px_92px_24px] items-center gap-2">
                  <select value={line.productId} onChange={(e) => update(line.key, { productId: e.target.value })} className={cx(inputClass, 'pr-6')} aria-label="Product">
                    <option value="">Product…</option>
                    {products.map((item) => (
                      <option key={item.id} value={String(item.id)}>
                        {item.name} ({item.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={line.quantity}
                    onChange={(e) => update(line.key, { quantity: e.target.value })}
                    placeholder={product?.unit ?? ''}
                    aria-label="Quantity"
                    className={cx(inputClass, 'px-2 text-right tabular-nums')}
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={line.unitPrice}
                    onChange={(e) => update(line.key, { unitPrice: e.target.value })}
                    placeholder="USh"
                    aria-label="Cost per unit"
                    className={cx(inputClass, 'px-2 text-right tabular-nums')}
                  />
                  <button
                    type="button"
                    onClick={() => setLines((current) => (current.length > 1 ? current.filter((item) => item.key !== line.key) : [blankLine()]))}
                    aria-label="Remove line"
                    className="flex size-6 items-center justify-center rounded text-caption hover:bg-paper hover:text-red-700"
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => setLines((current) => [...current, blankLine()])} className="mt-2 text-[12.5px] font-medium text-brand-deep hover:underline">
            + Add a line
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Expected">
            <input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Note">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" className={inputClass} />
          </Field>
        </div>

        <div className="flex items-baseline justify-between border-t border-line pt-3">
          <span className="text-[12.5px] text-muted-foreground">Order value</span>
          <span className="font-serif text-[20px] tabular-nums text-ink">{formatUgx(total)}</span>
        </div>
        {problem && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">{problem}</p>}
        <Button type="submit" variant="primary" disabled={busy || !ready} className="w-full">
          {busy ? 'Raising…' : 'Raise purchase order'}
        </Button>
      </form>
    </Panel>
  );
}
