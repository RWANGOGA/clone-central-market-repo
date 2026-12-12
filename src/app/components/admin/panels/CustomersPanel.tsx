import { useCallback, useEffect, useState } from 'react';
import { deactivateCustomer, listCustomers, type CustomerRow } from '../../../lib/adminApi';
import { formatUgx } from '../../../lib/currency';
import { Button, Cell, Empty, Loading, Page, Panel, SearchInput, Segmented, Table, Td, Th, formatDate } from '../ui';

const PAGE = 50;

export default function CustomersPanel({
  canDeactivate,
  flash,
  fail,
}: {
  /** customers.write: owners and the platform. Others can read but not cut access. */
  canDeactivate: boolean;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [rows, setRows] = useState<CustomerRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(true);
  const [offset, setOffset] = useState(0);
  const [confirming, setConfirming] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(query.trim());
      setOffset(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    const result = await listCustomers({ q: debounced || undefined, active, limit: PAGE, offset });
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setRows(result.data.data);
    setTotal(result.data.meta.total);
  }, [active, debounced, fail, offset]);

  useEffect(() => {
    load();
  }, [load]);

  const deactivate = async (customer: CustomerRow) => {
    setConfirming(null);
    const result = await deactivateCustomer(customer.id);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    flash(`${customer.fullName} can no longer sign in.`);
    await load();
  };

  return (
    <Page>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Segmented
          label="Account state"
          value={active ? 'active' : 'inactive'}
          onChange={(value) => {
            setActive(value === 'active');
            setOffset(0);
          }}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Deactivated' },
          ]}
        />
        <SearchInput value={query} onChange={setQuery} placeholder="Search name, phone or email" />
      </div>

      <Panel flush title="Customers" meta={loading ? 'Loading' : `${total.toLocaleString('en-US')} ${active ? 'active' : 'deactivated'}`}>
        {loading ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty title={debounced ? 'No customer matches' : 'No customers here'} body={debounced ? 'Try part of a name or a phone number.' : undefined} />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Customer</Th>
                  <Th className="hidden md:table-cell">Contact</Th>
                  <Th align="right">Orders</Th>
                  <Th align="right" className="hidden sm:table-cell">
                    Last order
                  </Th>
                  <Th align="right">Spent</Th>
                  {canDeactivate && active && <Th className="w-0" />}
                </tr>
              </thead>
              <tbody>
                {rows.map((customer) => (
                  <tr key={customer.id}>
                    <Td>
                      <Cell
                        primary={customer.fullName}
                        secondary={
                          <>
                            <span className="md:hidden">{customer.phone} · </span>
                            {[customer.district, customer.region].filter(Boolean).join(', ')}
                          </>
                        }
                      />
                    </Td>
                    <Td className="hidden md:table-cell">
                      <span className="block tabular-nums">{customer.phone}</span>
                      <span className="block text-[12px] text-muted-foreground">{customer.email ?? 'no email'}</span>
                    </Td>
                    <Td align="right">{customer.orderCount}</Td>
                    <Td align="right" className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                      {customer.lastOrderAt ? formatDate(customer.lastOrderAt) : '—'}
                    </Td>
                    <Td align="right">{formatUgx(customer.lifetimeValue)}</Td>
                    {canDeactivate && active && (
                      <Td align="right" className="whitespace-nowrap">
                        {confirming === customer.id ? (
                          <span className="inline-flex gap-1">
                            <Button size="sm" variant="danger" onClick={() => deactivate(customer)}>
                              Deactivate
                            </Button>
                            <Button size="sm" onClick={() => setConfirming(null)}>
                              Keep
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="quiet-danger" onClick={() => setConfirming(customer.id)}>
                            Deactivate
                          </Button>
                        )}
                      </Td>
                    )}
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
                    Previous
                  </Button>
                  <Button size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>
                    Next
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
