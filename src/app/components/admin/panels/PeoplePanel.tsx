import React, { useCallback, useEffect, useState } from 'react';
import { WORKER_KINDS, createWorker, listWorkers, updateWorker, type WorkerKind, type WorkerRow } from '../../../lib/adminApi';
import { Badge, Button, Empty, Field, Loading, Note, Page, Panel, Segmented, Table, Td, Th, inputClass } from '../ui';

const KIND_LABELS: Record<WorkerKind, string> = {
  deliverer: 'Deliverer',
  trader: 'Trader',
  picker: 'Picker',
  driver: 'Driver',
};

export default function PeoplePanel({
  marketId,
  isPlatform,
  flash,
  fail,
}: {
  marketId: number | null;
  isPlatform: boolean;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [rows, setRows] = useState<WorkerRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Everyone by default: the old default of "Deliverer" hid the rest of the
  // roster and made a market with only pickers look empty.
  const [kind, setKind] = useState<WorkerKind | ''>('');
  const [showLeft, setShowLeft] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<WorkerKind>('deliverer');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const result = await listWorkers();
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setRows(result.data);
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  // A platform account reading "All markets" has no market to add people to.
  const needsMarket = isPlatform && marketId == null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || needsMarket) return;
    setAdding(true);
    const result = await createWorker({ name: name.trim(), phone: phone.trim() || undefined, kind: role, marketId: marketId ?? undefined });
    setAdding(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setName('');
    setPhone('');
    flash(`${result.data.name} is on the roster.`);
    await load();
  };

  const patch = async (row: WorkerRow, change: { available?: boolean; active?: boolean }, message: string) => {
    setBusyId(row.id);
    const result = await updateWorker(row.id, change);
    setBusyId(null);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    flash(message);
    await load();
  };

  const current = rows.filter((row) => showLeft || row.active);
  const shown = kind ? current.filter((row) => row.kind === kind) : current;
  const count = (value: WorkerKind | '') => current.filter((row) => !value || row.kind === value).length;
  const available = rows.filter((row) => row.active && row.available && row.kind === 'deliverer').length;

  return (
    <Page>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="Kind of work"
              value={kind}
              onChange={setKind}
              options={[{ value: '' as const, label: 'Everyone', count: count('') }, ...WORKER_KINDS.map((item) => ({ value: item, label: `${KIND_LABELS[item]}s`, count: count(item) }))]}
            />
            <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
              <input type="checkbox" checked={showLeft} onChange={(e) => setShowLeft(e.target.checked)} className="accent-[var(--brand)]" />
              Show people who left
            </label>
          </div>

          <Panel flush title="Roster" meta={`${available} deliverer${available === 1 ? '' : 's'} available to take a basket now`}>
            {loading ? (
              <Loading />
            ) : shown.length === 0 ? (
              <Empty title="Nobody here yet" body="Add the people who carry, pick and trade for this market. Deliverers can then be named on an order." />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Name</Th>
                    <Th>Works as</Th>
                    <Th className="hidden sm:table-cell">Phone</Th>
                    <Th>Today</Th>
                    <Th className="w-0" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr key={row.id} className={row.active ? '' : 'opacity-60'}>
                      <Td className="font-medium">{row.name}</Td>
                      <Td className="text-muted-foreground">{KIND_LABELS[row.kind] ?? row.kind}</Td>
                      <Td className="hidden tabular-nums text-muted-foreground sm:table-cell">{row.phone ?? '—'}</Td>
                      <Td>
                        <Badge tone={!row.active ? 'muted' : row.available ? 'green' : 'gold'}>
                          {!row.active ? 'Left' : row.available ? 'Available' : 'Off today'}
                        </Badge>
                      </Td>
                      <Td align="right" className="whitespace-nowrap">
                        {row.active ? (
                          <span className="inline-flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={busyId === row.id}
                              onClick={() => patch(row, { available: !row.available }, `${row.name} is ${row.available ? 'off today' : 'available'}.`)}
                            >
                              {row.available ? 'Mark off' : 'Mark available'}
                            </Button>
                            <Button size="sm" variant="quiet-danger" disabled={busyId === row.id} onClick={() => patch(row, { active: false }, `${row.name} has left the roster.`)}>
                              Remove
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="ghost" disabled={busyId === row.id} onClick={() => patch(row, { active: true, available: true }, `${row.name} is back on the roster.`)}>
                            Bring back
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

        <Panel title="Add someone" meta="A roster entry, not a login." className="h-fit">
          {needsMarket ? (
            <Note>Choose a market under “Reading” first. People always work for one market.</Note>
          ) : (
            <form onSubmit={submit} className="space-y-3.5">
              <Field label="Name">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Musa Kato" className={inputClass} />
              </Field>
              <Field label="Phone" hint="Optional. Shown to staff when they hand over a basket.">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0772 000 000" inputMode="tel" className={inputClass} />
              </Field>
              <Field label="Works as">
                <select value={role} onChange={(e) => setRole(e.target.value as WorkerKind)} className={inputClass}>
                  {WORKER_KINDS.map((item) => (
                    <option key={item} value={item}>
                      {KIND_LABELS[item]}
                    </option>
                  ))}
                </select>
              </Field>
              <Button type="submit" variant="primary" disabled={!name.trim() || adding} className="w-full">
                {adding ? 'Adding…' : 'Add to roster'}
              </Button>
            </form>
          )}
        </Panel>
      </div>
    </Page>
  );
}
