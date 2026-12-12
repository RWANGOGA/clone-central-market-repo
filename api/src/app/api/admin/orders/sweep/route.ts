import { orders } from '@/db/schema';
import { marketScope } from '@/lib/marketScope';
import { json } from '@/lib/http';
import { guardAdmin } from '@/lib/adminAuth';
import { recordActivity } from '@/lib/activity';
import { sweepStaleOrders } from '@/lib/orderSweep';

/**
 * Cancel this market's orders that were placed but never paid for.
 * The same sweep also runs on its own in the background; see lib/orderSweep.
 */
export async function POST(request: Request) {
  const guard = await guardAdmin(request, 'orders.write');
  if (!guard.ok) return new Response(guard.message, { status: guard.status });
  const admin = guard.admin;

  const { cancelled, considered } = await sweepStaleOrders(
    // A market sweeps its own unpaid orders; another market's are not ours.
    marketScope(admin, orders.marketId),
  );

  await recordActivity({
    action: 'order.sweep',
    entity: 'order',
    before: null,
    after: { cancelled, considered },
    adminId: admin.id,
    adminEmail: admin.email,
  });

  return json({ data: { cancelled, considered } });
}
