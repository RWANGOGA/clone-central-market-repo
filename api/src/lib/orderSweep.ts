import { and, eq, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { orders, payments, nowText } from '@/db/schema';
import { cancelPendingOrder } from '@/lib/orderLifecycle';
import { createCustomerNotification } from '@/lib/notifications';

/** How long an order may sit unpaid before its stock goes back on the shelf. */
export const UNPAID_MINUTES = 15;

/**
 * Cancel orders that were placed but never paid for.
 *
 * Stock is reserved when the order is created, so an abandoned checkout holds
 * goods hostage until this runs. Cancellation goes through the shared
 * lifecycle helper: it is a compare-and-set on `pending`, it returns every line
 * through the stock ledger, and it marks the cart abandoned. A payment still in
 * flight is closed in the same transaction.
 *
 * `scope` narrows it to one market when a market's staff run it by hand.
 */
export async function sweepStaleOrders(scope?: SQL): Promise<{ cancelled: number; considered: number }> {
  const cutoff = sql`to_char(now() at time zone 'utc' - make_interval(mins => ${UNPAID_MINUTES}), 'YYYY-MM-DD HH24:MI:SS')`;
  const stale = await db
    .select()
    .from(orders)
    .where(and(eq(orders.status, 'pending'), lt(orders.createdAt, cutoff as never), scope))
    .limit(500);

  let cancelled = 0;
  for (const order of stale) {
    // Any settled attempt keeps the order alive, even if a later one failed:
    // the customer has paid, or agreed to pay the rider.
    const settled = await db
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.orderId, order.id), inArray(payments.status, ['succeeded', 'cod'])))
      .limit(1);
    if (settled.length > 0) continue;

    const result = await db.transaction(async (tx) => {
      const row = await cancelPendingOrder(
        tx,
        order.id,
        `Cancelled automatically: payment not received within ${UNPAID_MINUTES} minutes`,
        'system:sweep',
      );
      if (!row) return null;

      await tx
        .update(payments)
        .set({ status: 'cancelled', failureReason: 'Order expired before payment', settlementTokenHash: null, updatedAt: nowText })
        .where(and(eq(payments.orderId, order.id), inArray(payments.status, ['pending', 'awaiting_approval', 'processing'])));

      return row;
    });

    if (!result) continue;
    cancelled += 1;

    if (result.customerId) {
      await createCustomerNotification({
        customerId: result.customerId,
        type: 'order',
        title: 'Order cancelled',
        message: `Order ${result.reference} was cancelled because payment was not received. The items are back in stock.`,
      });
    }
  }

  return { cancelled, considered: stale.length };
}

let lastRun = 0;
let running: Promise<unknown> | null = null;

/**
 * Run the sweep in the background, at most once a minute per process.
 *
 * Nothing used to call the sweep — it was a staff-only POST with no button and
 * no schedule — so every abandoned checkout kept its stock reserved forever.
 * The API now runs it on the side of requests that happen all day (the shop's
 * catalogue, the order desk), which needs no cron and no paid scheduler on the
 * free hosting plan. It never delays or fails the request that triggered it.
 */
export function sweepSoon(): void {
  // Unit tests fake the database per route; a background sweep would run
  // against those fakes and only add noise.
  if (process.env.NODE_ENV === 'test') return;
  const now = Date.now();
  if (running || now - lastRun < 60_000) return;
  lastRun = now;
  running = sweepStaleOrders()
    .catch((err) => console.error('stale-order sweep failed', err))
    .finally(() => {
      running = null;
    });
}
