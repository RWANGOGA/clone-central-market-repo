import React, { useState } from 'react';
import { createMarket, type MarketRow } from '../../../lib/adminApi';
import { Badge, Button, Cell, Empty, Field, Page, Panel, Table, Td, Th, inputClass } from '../ui';

export default function MarketsPanel({
  markets,
  reload,
  flash,
  fail,
}: {
  markets: MarketRow[];
  reload: () => void;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [name, setName] = useState('');
  const [district, setDistrict] = useState('');
  const [region, setRegion] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const result = await createMarket({ name: name.trim(), district: district.trim() || undefined, region: region.trim() || undefined });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setName('');
    setDistrict('');
    setRegion('');
    flash(`${result.data.name} is open. Give it an owner under Staff accounts.`);
    reload();
  };

  return (
    <Page>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel flush title="Markets on the platform" meta={`${markets.length} open`}>
          {markets.length === 0 ? (
            <Empty title="No markets yet" body="Open the first market to start selling." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Market</Th>
                  <Th align="right">Products</Th>
                  <Th align="right">Out for delivery</Th>
                  <Th align="right">Roster</Th>
                </tr>
              </thead>
              <tbody>
                {markets.map((item) => (
                  <tr key={item.id}>
                    <Td>
                      <Cell
                        primary={
                          <span className="flex items-center gap-2">
                            {item.name}
                            {!item.active && <Badge tone="muted">Closed</Badge>}
                          </span>
                        }
                        secondary={[item.district, item.region].filter(Boolean).join(', ') || item.slug}
                      />
                    </Td>
                    <Td align="right">{item.products ?? 0}</Td>
                    <Td align="right">{item.deliveriesInProgress ?? 0}</Td>
                    <Td align="right">{item.workers ?? 0}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>

        <Panel title="Open a market" meta="Starts empty: no products, staff or roster." className="h-fit">
          <form onSubmit={submit} className="space-y-3.5">
            <Field label="Name">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nakasero Market" className={inputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="District">
                <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="Kampala" className={inputClass} />
              </Field>
              <Field label="Region">
                <input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Central" className={inputClass} />
              </Field>
            </div>
            <Button type="submit" variant="primary" disabled={busy || !name.trim()} className="w-full">
              {busy ? 'Opening…' : 'Open market'}
            </Button>
          </form>
        </Panel>
      </div>
    </Page>
  );
}
