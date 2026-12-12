import React, { useCallback, useEffect, useState } from 'react';
import {
  createAdmin,
  listAdmins,
  updateAdmin,
  type AdminAccount,
  type AdminChange,
  type AdminIdentity,
  type AdminRole,
  type MarketRow,
} from '../../../lib/adminApi';
import { ROLE_LABELS } from '../tabs';
import { Badge, Button, Cell, Empty, Field, Loading, Note, Page, Panel, Table, Td, Th, compactSelectClass, formatAgo, inputClass } from '../ui';

const ROLE_HINTS: Record<AdminRole, string> = {
  super: 'The platform: every market, every permission, and opening new markets.',
  owner: 'Everything in one market, including its staff accounts and customer access.',
  manager: 'Catalogue, stock, orders, refunds, promo codes and buying.',
  staff: 'Fulfils orders only.',
};

const RANK: Record<AdminRole, number> = { staff: 1, manager: 2, owner: 3, super: 4 };

export default function AdminsPanel({
  admin,
  markets,
  flash,
  fail,
}: {
  admin: AdminIdentity;
  markets: MarketRow[];
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const asPlatform = admin.marketId == null;
  const asSuper = asPlatform && admin.role === 'super';
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [resetFor, setResetFor] = useState<number | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const marketLabel = (id: number | null | undefined) =>
    id == null ? 'All markets' : (markets.find((item) => item.id === id)?.name ?? `Market ${id}`);

  /** Mirrors the API: below the platform, you manage only those ranked under you. */
  const canManage = (account: AdminAccount) => account.id !== admin.id && (asSuper || RANK[account.role] < RANK[admin.role]);
  const grantable: AdminRole[] = asSuper ? ['super', 'owner', 'manager', 'staff'] : (['owner', 'manager', 'staff'] as AdminRole[]).filter((role) => RANK[role] <= RANK[admin.role]);

  const load = useCallback(async () => {
    const result = await listAdmins();
    setLoading(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setAccounts(result.data);
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  const change = async (account: AdminAccount, patch: AdminChange, message: string) => {
    setPendingId(account.id);
    const result = await updateAdmin(account.id, patch);
    setPendingId(null);
    // Reload either way: a refused change must not leave a select showing a
    // value the server did not accept.
    await load();
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setResetFor(null);
    setResetPassword('');
    flash(message);
  };

  const activeCount = accounts.filter((account) => account.active).length;

  return (
    <Page wide>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel flush title="Accounts" meta={`${activeCount} active of ${accounts.length}`}>
          {loading ? (
            <Loading />
          ) : accounts.length === 0 ? (
            <Empty title="No accounts" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Person</Th>
                  <Th>Role</Th>
                  {asPlatform && <Th className="hidden md:table-cell">Market</Th>}
                  <Th className="hidden 2xl:table-cell">Last sign-in</Th>
                  <Th className="w-0" />
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const self = account.id === admin.id;
                  const manageable = canManage(account);
                  const pending = pendingId === account.id;
                  return (
                    <React.Fragment key={account.id}>
                      <tr className={account.active ? '' : 'bg-paper/50'}>
                        <Td>
                          <Cell
                            primary={
                              <span className="flex flex-wrap items-center gap-1.5">
                                {account.name}
                                {self && <Badge tone="blue">You</Badge>}
                                {!account.active && <Badge tone="muted">Disabled</Badge>}
                              </span>
                            }
                            secondary={account.email}
                          />
                        </Td>
                        <Td>
                          {manageable ? (
                            <select
                              value={account.role}
                              disabled={pending}
                              title={ROLE_HINTS[account.role]}
                              onChange={(event) => {
                                const role = event.target.value as AdminRole;
                                change(account, role === 'super' ? { role, marketId: null } : { role }, `${account.name} is now ${ROLE_LABELS[role].toLowerCase()}.`);
                              }}
                              className={compactSelectClass}
                            >
                              {[...new Set([...grantable, account.role])].map((role) => (
                                <option key={role} value={role}>
                                  {ROLE_LABELS[role]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[13px]">{ROLE_LABELS[account.role]}</span>
                          )}
                        </Td>
                        {asPlatform && (
                          <Td className="hidden md:table-cell">
                            {asSuper && manageable && account.role !== 'super' ? (
                              <select
                                value={account.marketId == null ? '' : String(account.marketId)}
                                disabled={pending}
                                onChange={(event) =>
                                  change(account, { marketId: event.target.value === '' ? null : Number(event.target.value) }, `${account.name} moved.`)
                                }
                                className={compactSelectClass}
                              >
                                {markets.map((item) => (
                                  <option key={item.id} value={String(item.id)}>
                                    {item.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="text-[13px] text-muted-foreground">{marketLabel(account.marketId)}</span>
                            )}
                          </Td>
                        )}
                        <Td className="hidden text-[12.5px] text-muted-foreground 2xl:table-cell">
                          {account.lastLoginAt ? formatAgo(account.lastLoginAt) : 'Never'}
                          <span className="block text-caption">
                            {account.activeSessions} open session{account.activeSessions === 1 ? '' : 's'}
                          </span>
                        </Td>
                        <Td align="right" className="whitespace-nowrap">
                          {manageable ? (
                            <span className="inline-flex gap-1">
                              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setResetFor(resetFor === account.id ? null : account.id)}>
                                Set password
                              </Button>
                              {account.activeSessions > 0 && (
                                <Button size="sm" variant="ghost" disabled={pending} onClick={() => change(account, { revokeSessions: true }, `${account.name} is signed out everywhere.`)}>
                                  Sign out
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant={account.active ? 'quiet-danger' : 'ghost'}
                                disabled={pending}
                                onClick={() => change(account, { active: !account.active }, account.active ? `${account.name} can no longer sign in.` : `${account.name} can sign in again.`)}
                              >
                                {account.active ? 'Disable' : 'Enable'}
                              </Button>
                            </span>
                          ) : (
                            <span className="text-[12px] text-caption">{self ? 'Use the account menu' : 'Above your role'}</span>
                          )}
                        </Td>
                      </tr>
                      {resetFor === account.id && (
                        <tr>
                          <Td colSpan={asPlatform ? 5 : 4} className="bg-paper/60">
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                change(account, { password: resetPassword }, `New password set for ${account.name}. They have been signed out.`);
                              }}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <span className="text-[12.5px] text-muted-foreground">New password for {account.name}:</span>
                              <input
                                type="password"
                                autoComplete="new-password"
                                value={resetPassword}
                                onChange={(event) => setResetPassword(event.target.value)}
                                placeholder="At least 10 characters"
                                className={`${inputClass} h-8 max-w-[240px]`}
                                autoFocus
                              />
                              <Button type="submit" size="sm" variant="primary" disabled={resetPassword.length < 10 || pending}>
                                Save
                              </Button>
                              <Button size="sm" onClick={() => setResetFor(null)}>
                                Cancel
                              </Button>
                            </form>
                          </Td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Panel>

        <NewAccount asPlatform={asPlatform} roles={grantable} markets={markets} onCreated={load} flash={flash} fail={fail} />
      </div>
    </Page>
  );
}

function NewAccount({
  asPlatform,
  roles,
  markets,
  onCreated,
  flash,
  fail,
}: {
  asPlatform: boolean;
  roles: AdminRole[];
  markets: MarketRow[];
  onCreated: () => Promise<void>;
  flash: (m: string) => void;
  fail: (m: string) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AdminRole>('staff');
  const [marketId, setMarketId] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const needsMarket = asPlatform && role !== 'super';
  const ready = name.trim().length >= 2 && email.includes('@') && password.length >= 10 && (!needsMarket || marketId !== '');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    const result = await createAdmin({
      name: name.trim(),
      email: email.trim(),
      role,
      password,
      ...(asPlatform ? { marketId: role === 'super' ? null : Number(marketId) } : {}),
    });
    setBusy(false);
    if (!result) return fail('Could not reach the service.');
    if (!result.ok) return fail(result.error);
    setName('');
    setEmail('');
    setPassword('');
    setRole('staff');
    setMarketId('');
    flash(`${result.data.name} can now sign in.`);
    await onCreated();
  };

  return (
    <Panel title="Add an account" meta="Share the temporary password in person." className="h-fit">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Full name">
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Email">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Role" hint={ROLE_HINTS[role]}>
          <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)} className={inputClass}>
            {roles.map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        {asPlatform && role === 'super' && <Note>A super admin belongs to no market: it works across all of them.</Note>}
        {needsMarket && (
          <Field label="Market">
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
        <Field label="Temporary password" hint="At least 10 characters. They can change it from the account menu.">
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>
        <Button type="submit" variant="primary" disabled={!ready || busy} className="w-full">
          {busy ? 'Creating…' : 'Create account'}
        </Button>
      </form>
    </Panel>
  );
}
