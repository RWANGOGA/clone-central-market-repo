import { describe, expect, it, vi } from 'vitest';

/**
 * Staff notices must never include a customer's notices.
 *
 * Customer rows also carry a null adminId, so a filter of "adminId is null"
 * read as "a broadcast to staff" leaked every shopper's payment and order
 * notices into the console — and "mark all read" marked them read for the
 * shopper. The SQL the route builds is rendered and inspected.
 */

const { requireAdmin, db, state } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  db: {} as Record<string, any>,
  state: { where: [] as unknown[] },
}));

function chain() {
  const builder: any = {
    from: () => builder,
    where(arg: unknown) {
      state.where.push(arg);
      return builder;
    },
    orderBy: () => builder,
    limit: () => builder,
    set: () => builder,
    returning: () => builder,
    then: (resolve: (rows: unknown[]) => void) => resolve([{ count: 0 }]),
  };
  return builder;
}

db.select = () => chain();
db.update = () => chain();

vi.mock('@/db', () => ({ db }));
vi.mock('@/lib/catalogue', () => ({ requireAdmin }));

import { PgDialect } from 'drizzle-orm/pg-core';
import { GET, PATCH } from './notifications/route';

function sqlText(node: unknown): string {
  if (node == null) return '';
  const query = new PgDialect().sqlToQuery(node as never);
  return query.sql;
}

const owner = { id: 3, email: 'o@m.test', name: 'O', role: 'owner' as const, marketId: 7 };
const platform = { ...owner, role: 'super' as const, marketId: null };

describe('staff notices audience', () => {
  for (const [label, admin] of [
    ['a market owner', owner],
    ['the platform', platform],
  ] as const) {
    it(`excludes customer notices for ${label}`, async () => {
      state.where.length = 0;
      requireAdmin.mockResolvedValue(admin);
      await GET(new Request('http://localhost/api/admin/notifications'));
      expect(state.where.length).toBeGreaterThan(0);
      for (const where of state.where) {
        expect(sqlText(where)).toContain('"customer_id" is null');
      }
    });
  }

  it('cannot mark a customer notice read with "all"', async () => {
    state.where.length = 0;
    requireAdmin.mockResolvedValue(owner);
    await PATCH(
      new Request('http://localhost/api/admin/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ all: true }),
      }),
    );
    expect(state.where.length).toBeGreaterThan(0);
    expect(sqlText(state.where[0])).toContain('"customer_id" is null');
  });
});
