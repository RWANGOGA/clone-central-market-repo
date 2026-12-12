import { useCallback, useEffect, useState } from 'react';
import { analyticsExportUrl, listActivity, type ActivityRow } from '../../../lib/adminApi';
import { Badge, Button, Empty, Loading, Page, Panel, Segmented, Table, Td, Th, formatDateTime, type Tone } from '../ui';

const PAGE = 50;

/** What happened, in words a market owner would use. */
const ACTIONS: Record<string, { label: string; tone: Tone }> = {
  'product.create': { label: 'Added product', tone: 'green' },
  'product.update': { label: 'Edited product', tone: 'neutral' },
  'product.restore': { label: 'Restored product', tone: 'green' },
  'product.price_history': { label: 'Changed price', tone: 'gold' },
  'order.status': { label: 'Moved order', tone: 'neutral' },
  'order.sweep': { label: 'Closed stale orders', tone: 'muted' },
  'order.refund': { label: 'Recorded refund', tone: 'red' },
  'order.reject': { label: 'Refused a line', tone: 'red' },
  'order.assign': { label: 'Named deliverer', tone: 'neutral' },
  'payment.collect': { label: 'Took cash', tone: 'green' },
  'payment.settle': { label: 'Marked payment received', tone: 'green' },
  'inventory.adjust': { label: 'Adjusted stock', tone: 'gold' },
  'purchase_order.create': { label: 'Raised purchase order', tone: 'neutral' },
  'purchase_order.receive': { label: 'Received delivery', tone: 'green' },
  'purchase_order.cancel': { label: 'Cancelled purchase order', tone: 'muted' },
  'supplier.create': { label: 'Added supplier', tone: 'neutral' },
  'promo.create': { label: 'Created promo code', tone: 'neutral' },
  'promo.pause': { label: 'Paused promo code', tone: 'gold' },
  'promo.resume': { label: 'Resumed promo code', tone: 'green' },
  'customer.deactivate': { label: 'Deactivated customer', tone: 'red' },
  'admin.create': { label: 'Added staff account', tone: 'blue' },
  'admin.update': { label: 'Changed staff account', tone: 'blue' },
  'admin.revoke': { label: 'Signed staff out', tone: 'blue' },
  'admin.password_change': { label: 'Changed own password', tone: 'blue' },
  'market.create': { label: 'Opened market', tone: 'green' },
  'market.update': { label: 'Changed market', tone: 'neutral' },
  'worker.create': { label: 'Added to roster', tone: 'neutral' },
  'worker.update': { label: 'Changed roster', tone: 'neutral' },
};

const ENTITIES = [
  { value: '', label: 'Everything' },
  { value: 'order', label: 'Orders' },
  { value: 'product', label: 'Products' },
  { value: 'promo', label: 'Promos' },
  { value: 'admin', label: 'Staff' },
];

/** A one-line account of the change, from the before/after the API stored. */
function summarise(row: ActivityRow): string {
  const after = row.after ?? {};
  const before = row.before ?? {};
  const parts: string[] = [];
  for (const [key, value] of Object.entries(after)) {
    if (value === null || typeof value === 'object') continue;
    const previous = before[key];
    if (previous !== undefined && previous !== null && previous !== value && typeof previous !== 'object') {
      parts.push(`${key} ${previous} → ${value}`);
    } else if (previous === undefined) {
      parts.push(`${key} ${value}`);
    }
    if (parts.length >= 3) break;
  }
  return parts.join(' · ');
}

export default function ActivityPanel({ fail }: { flash: (m: string) => void; fail: (m: string) => void }) {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [total, setTotal] = useState(0);
  const [entity, setEntity] = useState('');
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const result = await listActivity({ entity: entity || undefined, limit: PAGE, offset });
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setRows(result.data.data);
    setTotal(result.data.meta.total);
  }, [entity, fail, offset]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="What changed"
          value={entity}
          onChange={(value) => {
            setEntity(value);
            setOffset(0);
          }}
          options={ENTITIES}
        />
        <a href={analyticsExportUrl('activity')} className="text-[12.5px] font-medium text-brand-deep hover:underline">
          Download as CSV
        </a>
      </div>

      <Panel flush title="Activity" meta={`${total.toLocaleString('en-US')} recorded changes`}>
        {loading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty title="Nothing recorded yet" body="Every change staff make to orders, stock, products and accounts is listed here." />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>What</Th>
                  <Th className="hidden md:table-cell">Detail</Th>
                  <Th>Who</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const action = ACTIONS[row.action] ?? { label: row.action, tone: 'neutral' as Tone };
                  return (
                    <tr key={row.id}>
                      <Td className="whitespace-nowrap text-[12.5px] text-muted-foreground">{formatDateTime(row.createdAt)}</Td>
                      <Td>
                        <Badge tone={action.tone}>{action.label}</Badge>
                        {row.entityId && <span className="ml-2 font-mono text-[12px] text-muted-foreground">{row.entityId}</span>}
                      </Td>
                      <Td className="hidden max-w-[360px] truncate text-[12.5px] text-muted-foreground md:table-cell">{summarise(row) || '—'}</Td>
                      <Td className="max-w-[200px] truncate text-[12.5px]">{row.adminEmail ?? 'System'}</Td>
                    </tr>
                  );
                })}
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
    </Page>
  );
}
