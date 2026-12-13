import { and, eq, lt } from 'drizzle-orm';
import { db } from '@/db';
import { customerSessions, customers } from '@/db/schema';
import { hashToken, readCustomerSessionToken } from './customerAuth';
import { judgeSession } from './sessionPolicy';

/**
 * The signed-in customer, or null. A session past its deadline or idle for
 * too long (lib/sessionPolicy.ts) is deleted here, so the cookie is dead from
 * that moment even if the browser keeps sending it.
 */
export async function getCurrentCustomer(request: Request): Promise<typeof customers.$inferSelect | null> {
  const token = readCustomerSessionToken(request.headers.get('cookie'));
  if (!token) return null;

  const tokenHash = hashToken(token);
  const session = await db.query.customerSessions.findFirst({
    where: eq(customerSessions.tokenHash, tokenHash),
  });
  if (!session) return null;

  const verdict = judgeSession(session, request);
  if (!verdict.alive) {
    await db.delete(customerSessions).where(eq(customerSessions.id, session.id));
    return null;
  }
  if (verdict.touch) {
    await db.update(customerSessions).set({ lastSeenAt: verdict.touch }).where(eq(customerSessions.id, session.id));
  }

  const customer = await db.query.customers.findFirst({
    where: and(eq(customers.id, session.customerId), eq(customers.active, true)),
  });
  if (!customer) {
    await db.delete(customerSessions).where(eq(customerSessions.id, session.id));
    return null;
  }

  return customer;
}

/** Removes any stale customer sessions during login or an authenticated request. */
export async function pruneExpiredCustomerSessions(): Promise<void> {
  await db.delete(customerSessions).where(lt(customerSessions.expiresAt, new Date().toISOString()));
}

export async function revokeCustomerSessions(customerId: number): Promise<void> {
  await db.delete(customerSessions).where(eq(customerSessions.customerId, customerId));
}
