import React, { useCallback, useEffect, useState } from 'react';
import { createSupplier, listSuppliers, type AdminIdentity, type SupplierRow } from '../../../lib/adminApi';
import { Badge, Button, Cell, Empty, Field, Loading, Note, Page, Panel, Table, Td, Th, formatDate, inputClass } from '../ui';

export default function SuppliersPanel({
  admin,
  activeMarket,
  flash,
  fail,
}: {
  admin: AdminIdentity;
  activeMarket: number | null;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [rows, setRows] = useState<SupplierRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [district, setDistrict] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await listSuppliers();
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setRows(result.data.data);
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  const isPlatform = admin.marketId == null;
  const needsMarket = isPlatform && activeMarket == null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2 || needsMarket) return;
    setBusy(true);
    const result = await createSupplier({
      name: name.trim(),
      contactName: contact.trim() || undefined,
      phone: phone.trim() || undefined,
      district: district.trim() || undefined,
      ...(isPlatform && activeMarket != null ? { marketId: activeMarket } : {}),
    });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setName('');
    setContact('');
    setPhone('');
    setDistrict('');
    flash(`${result.data.name} added. Raise a purchase order to buy from them.`);
    await load();
  };

  return (
    <Page>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel flush title="Suppliers" meta={`${rows.length} on the books`}>
          {loading ? (
            <Loading />
          ) : rows.length === 0 ? (
            <Empty title="No suppliers yet" body="Add the farms and traders this market buys from, then order stock from them." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Supplier</Th>
                  <Th className="hidden sm:table-cell">Contact</Th>
                  <Th align="right">Products</Th>
                  <Th align="right" className="hidden md:table-cell">
                    Since
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <Td>
                      <Cell
                        primary={
                          <span className="flex items-center gap-2">
                            {row.name}
                            {!row.active && <Badge tone="muted">Inactive</Badge>}
                          </span>
                        }
                        secondary={[row.district, row.region].filter(Boolean).join(', ') || undefined}
                      />
                    </Td>
                    <Td className="hidden sm:table-cell">
                      <span className="block">{row.contactName ?? '—'}</span>
                      <span className="block text-[12px] tabular-nums text-muted-foreground">{row.phone ?? ''}</span>
                    </Td>
                    <Td align="right">{row.productCount ?? 0}</Td>
                    <Td align="right" className="hidden whitespace-nowrap text-muted-foreground md:table-cell">
                      {formatDate(row.createdAt)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>

        <Panel title="Add a supplier" className="h-fit">
          {needsMarket ? (
            <Note>Choose a market under “Reading” first. A supplier is one market's relationship.</Note>
          ) : (
            <form onSubmit={submit} className="space-y-3.5">
              <Field label="Name">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Bukalasi Farm" className={inputClass} />
              </Field>
              <Field label="Contact person">
                <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Optional" className={inputClass} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Phone">
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Optional" className={inputClass} />
                </Field>
                <Field label="District">
                  <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Optional" className={inputClass} />
                </Field>
              </div>
              <Button type="submit" variant="primary" disabled={busy || name.trim().length < 2} className="w-full">
                {busy ? 'Adding…' : 'Add supplier'}
              </Button>
            </form>
          )}
        </Panel>
      </div>
    </Page>
  );
}
