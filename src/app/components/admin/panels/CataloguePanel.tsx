import React, { useCallback, useEffect, useState } from 'react';
import {
  adjustInventory,
  createProduct,
  fileToDataUrl,
  listAdminProducts,
  restoreProduct,
  updateProduct,
  withdrawProduct,
  type AdminIdentity,
  type AdminProduct,
  type MarketRow,
  type ProductDraft,
} from '../../../lib/adminApi';
import { assetUrl } from '../../../lib/apiBase';
import { formatUgx } from '../../../lib/currency';
import {
  Badge,
  Button,
  Cell,
  Empty,
  Field,
  Loading,
  Page,
  Panel,
  SearchInput,
  Segmented,
  Table,
  Td,
  Th,
  cx,
  inputClass,
  textareaClass,
} from '../ui';

const UNITS = ['kg', 'each', 'pint', 'bunch', 'crate'] as const;

type View = 'all' | 'active' | 'withdrawn';

const EMPTY: ProductDraft = {
  name: '',
  description: '',
  farm: '',
  location: '',
  priceValue: 0,
  unit: 'kg',
  stock: 0,
  dietary: [],
};

function stockTone(state: string) {
  return state === 'out' ? 'red' : state === 'low' ? 'gold' : 'green';
}

export default function CataloguePanel({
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
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('active');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  // null = closed, 'new' = adding, a product = editing it.
  const [editing, setEditing] = useState<AdminProduct | 'new' | null>(null);
  const canWrite = admin.role !== 'staff';

  const load = useCallback(async () => {
    const result = await listAdminProducts();
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setProducts(result.data);
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Stock is owned by the ledger. The old +1/−1 buttons patched the product's
   * stock column directly, which the API refuses with 422 by design, so every
   * click failed. A quick change here is a ledger correction with a reason.
   */
  const nudge = async (product: AdminProduct, delta: number) => {
    setBusyId(product.id);
    const result = await adjustInventory(product.id, {
      delta,
      reason: 'correction',
      note: 'Counted on the shelf (catalogue)',
    });
    setBusyId(null);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setProducts((current) =>
      current.map((p) =>
        p.id === product.id
          ? { ...p, stock: result.data.stock, stockState: result.data.state, remaining: result.data.remaining }
          : p,
      ),
    );
  };

  const toggle = async (product: AdminProduct) => {
    setBusyId(product.id);
    const result = product.active ? await withdrawProduct(product.id) : await restoreProduct(product.id);
    setBusyId(null);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setProducts((current) => current.map((p) => (p.id === product.id ? { ...p, active: !product.active } : p)));
    flash(product.active ? `${product.name} is off the shelf.` : `${product.name} is back on the shelf.`);
  };

  const withdrawnCount = products.filter((p) => !p.active).length;
  const lowCount = products.filter((p) => p.active && p.stockState !== 'in_stock').length;
  const needle = query.trim().toLowerCase();
  const visible = products
    .filter((p) => (view === 'all' ? true : view === 'active' ? p.active : !p.active))
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.farm.toLowerCase().includes(needle));

  return (
    <Page>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Segmented
            label="Catalogue filter"
            value={view}
            onChange={setView}
            options={[
              { value: 'active', label: 'On shelf', count: products.length - withdrawnCount },
              { value: 'withdrawn', label: 'Withdrawn', count: withdrawnCount },
              { value: 'all', label: 'All', count: products.length },
            ]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Search name or farm" />
        </div>
        {canWrite && (
          <Button variant="primary" onClick={() => setEditing('new')}>
            Add product
          </Button>
        )}
      </div>

      <Panel
        flush
        title="Products"
        meta={
          loading
            ? 'Loading'
            : `${visible.length} shown${lowCount > 0 ? ` · ${lowCount} running low` : ''}`
        }
      >
        {loading ? (
          <Loading label="Loading the catalogue…" />
        ) : visible.length === 0 ? (
          <Empty
            title={view === 'withdrawn' ? 'Nothing is withdrawn' : needle ? 'No product matches' : 'The shelf is empty'}
            body={
              view === 'withdrawn'
                ? 'Withdrawn products stay here so they can be restored.'
                : needle
                  ? 'Try a different name or farm.'
                  : 'Add the first product to put it in the shop.'
            }
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Product</Th>
                <Th className="hidden md:table-cell">Farm</Th>
                <Th align="right">Price</Th>
                <Th align="right">On shelf</Th>
                <Th className="w-0" />
              </tr>
            </thead>
            <tbody>
              {visible.map((product) => (
                <tr key={product.id} className={cx('group', !product.active && 'bg-paper/50')}>
                  <Td>
                    <div className="flex items-center gap-3">
                      <Thumb src={product.images[0]} name={product.name} />
                      <div className="min-w-0">
                        <Cell
                          primary={
                            <span className="flex items-center gap-2">
                              {product.name}
                              {!product.active && <Badge tone="muted">Withdrawn</Badge>}
                            </span>
                          }
                          secondary={<span className="md:hidden">{product.farm}</span>}
                        />
                      </div>
                    </div>
                  </Td>
                  <Td className="hidden text-muted-foreground md:table-cell">
                    {product.farm}
                    <span className="block text-[12px] text-caption">{product.location}</span>
                  </Td>
                  <Td align="right">
                    {formatUgx(product.priceValue)}
                    <span className="block text-[12px] text-muted-foreground">per {product.unit}</span>
                  </Td>
                  <Td align="right">
                    <div className="flex items-center justify-end gap-1.5">
                      {canWrite && product.active && (
                        <StepButton label={`One less ${product.name}`} disabled={busyId === product.id || product.stock < 1} onClick={() => nudge(product, -1)}>
                          −
                        </StepButton>
                      )}
                      <span className="min-w-[72px] text-right">
                        <Badge tone={product.active ? stockTone(product.stockState) : 'muted'}>
                          {product.stock} {product.unit}
                        </Badge>
                      </span>
                      {canWrite && product.active && (
                        <StepButton label={`One more ${product.name}`} disabled={busyId === product.id} onClick={() => nudge(product, 1)}>
                          +
                        </StepButton>
                      )}
                    </div>
                  </Td>
                  <Td align="right" className="whitespace-nowrap">
                    {canWrite && (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setEditing(product)}>
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant={product.active ? 'quiet-danger' : 'ghost'}
                          disabled={busyId === product.id}
                          onClick={() => toggle(product)}
                        >
                          {product.active ? 'Withdraw' : 'Restore'}
                        </Button>
                      </div>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      {editing && (
        <ProductEditor
          product={editing === 'new' ? null : editing}
          markets={markets}
          isPlatform={admin.marketId == null}
          defaultMarket={activeMarket}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            flash(message);
            await load();
          }}
          fail={fail}
        />
      )}
    </Page>
  );
}

function StepButton({
  children,
  label,
  disabled,
  onClick,
}: {
  children: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-6 items-center justify-center rounded-[4px] border border-line text-[14px] leading-none text-ink opacity-60 transition hover:bg-paper hover:opacity-100 disabled:opacity-25 group-hover:opacity-100"
    >
      {children}
    </button>
  );
}

function Thumb({ src, name }: { src?: string; name: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[4px] border border-line bg-paper font-serif text-[15px] text-muted-foreground">
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={assetUrl(src)}
      alt=""
      onError={() => setBroken(true)}
      className="size-10 shrink-0 rounded-[4px] border border-line object-cover"
    />
  );
}

/**
 * Add or edit one product in a side sheet, so the list stays in view.
 * Stock is not editable here once a product exists: that belongs to the ledger.
 */
function ProductEditor({
  product,
  markets,
  isPlatform,
  defaultMarket,
  onClose,
  onSaved,
  fail,
}: {
  product: AdminProduct | null;
  markets: MarketRow[];
  isPlatform: boolean;
  defaultMarket: number | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
  fail: (m: string) => void;
}) {
  const [draft, setDraft] = useState<ProductDraft>(
    product
      ? {
          name: product.name,
          description: product.description,
          farm: product.farm,
          location: product.location,
          priceValue: product.priceValue,
          unit: product.unit,
          stock: product.stock,
          dietary: product.dietary,
        }
      : EMPTY,
  );
  const [image, setImage] = useState<string | undefined>();
  const [marketId, setMarketId] = useState(defaultMarket != null ? String(defaultMarket) : '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const set = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const needsMarket = !product && isPlatform;
  const issues = [
    draft.name.trim().length < 2 && 'a name',
    draft.description.trim().length < 10 && 'a description of at least 10 characters',
    draft.farm.trim().length < 2 && 'the farm',
    draft.location.trim().length < 2 && 'where it comes from',
    (!Number.isInteger(draft.priceValue) || draft.priceValue < 1) && 'a whole-shilling price',
    needsMarket && !marketId && 'a market',
  ].filter(Boolean) as string[];

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (issues.length > 0) {
      setProblem(`Still needed: ${issues.join(', ')}.`);
      return;
    }
    setBusy(true);
    setProblem(null);
    const base = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      farm: draft.farm.trim(),
      location: draft.location.trim(),
      priceValue: draft.priceValue,
      unit: draft.unit,
      ...(image ? { imageDataUrl: image } : {}),
    };
    const result = product
      ? await updateProduct(product.id, base)
      : await createProduct({
          ...base,
          stock: draft.stock,
          dietary: [],
          ...(needsMarket ? { marketId: Number(marketId) } : {}),
        });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) {
      setProblem(result.error);
      return;
    }
    await onSaved(product ? `Saved ${base.name}.` : `${base.name} is on the shelf.`);
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-label={product ? `Edit ${product.name}` : 'Add a product'}>
      <button className="flex-1 cursor-default" aria-label="Close" onClick={onClose} />
      <form onSubmit={submit} className="flex h-full w-full max-w-[460px] flex-col border-l border-line bg-white">
        <div className="flex items-start justify-between border-b border-line px-5 py-4">
          <div>
            <p className="font-serif text-[20px] text-ink">{product ? product.name : 'Add a product'}</p>
            <p className="text-[12.5px] text-muted-foreground">
              {product ? 'Changes show in the shop as soon as they are saved.' : 'It goes on the shelf as soon as it is added.'}
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <Field label="Name">
            <input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Green pepper" className={inputClass} />
          </Field>
          <Field label="Description" hint="What the shopper reads on the product page.">
            <textarea
              value={draft.description}
              onChange={(e) => set('description', e.target.value)}
              rows={4}
              placeholder="Firm, glossy green peppers picked this week."
              className={cx(textareaClass, 'resize-y')}
            />
          </Field>
          {needsMarket && (
            <Field label="Market" hint="Your account spans every market, so choose which shelf this goes on.">
              <select value={marketId} onChange={(e) => setMarketId(e.target.value)} className={inputClass}>
                <option value="">Choose a market</option>
                {markets.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Farm">
              <input value={draft.farm} onChange={(e) => set('farm', e.target.value)} placeholder="Nabugabo Farm" className={inputClass} />
            </Field>
            <Field label="From">
              <input value={draft.location} onChange={(e) => set('location', e.target.value)} placeholder="Wakiso District" className={inputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-[1fr_120px] gap-3">
            <Field label="Price (USh)">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                value={draft.priceValue || ''}
                onChange={(e) => set('priceValue', Math.round(Number(e.target.value)))}
                placeholder="8500"
                className={cx(inputClass, 'tabular-nums')}
              />
            </Field>
            <Field label="Sold per">
              <select value={draft.unit} onChange={(e) => set('unit', e.target.value)} className={inputClass}>
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {!product && (
            <Field label="Opening stock" hint="Recorded in the ledger as the opening count.">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={draft.stock}
                onChange={(e) => set('stock', Math.max(0, Math.round(Number(e.target.value))))}
                className={cx(inputClass, 'tabular-nums')}
              />
            </Field>
          )}
          <p className="rounded-md border border-line bg-paper/70 px-3 py-2 text-[12.5px] text-muted-foreground">
            The shop will show{' '}
            <span className="font-medium text-ink">
              {draft.priceValue > 0 ? formatUgx(draft.priceValue) : 'the price'} per {draft.unit}
            </span>
            .
          </p>
          <Field label={product?.images.length ? 'Replace photo' : 'Photo'} hint="PNG, JPEG, WebP or AVIF, up to 5 MB.">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/avif"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return setImage(undefined);
                if (file.size > 5 * 1024 * 1024) return setProblem('That photo is over 5 MB.');
                try {
                  setImage(await fileToDataUrl(file));
                } catch {
                  setProblem('That file could not be read.');
                }
              }}
              className="block w-full text-[12.5px] text-muted-foreground file:mr-3 file:h-8 file:rounded-md file:border file:border-line file:bg-white file:px-3 file:text-[12.5px] file:font-medium file:text-ink"
            />
          </Field>
          {problem && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">{problem}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : product ? 'Save changes' : 'Add product'}
          </Button>
        </div>
      </form>
    </div>
  );
}
