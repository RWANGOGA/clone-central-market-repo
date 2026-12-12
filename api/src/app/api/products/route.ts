import { sweepSoon } from '@/lib/orderSweep';
import { and, asc, eq, or } from 'drizzle-orm';
import { db } from '@/db';
import { products } from '@/db/schema';
import { json, toProductDto } from '@/lib/http';
import { requireAdmin } from '@/lib/catalogue';

export async function GET(request: Request) {
  // Release stock held by abandoned checkouts; throttled, never awaited.
  sweepSoon();
  const url = new URL(request.url);
  const search = url.searchParams.get('search')?.trim();
  const includeInactiveRequested = url.searchParams.get('includeInactive') === 'true';
  const admin = includeInactiveRequested ? await requireAdmin(request) : null;

  const query = db.select().from(products).$dynamic();
  // Staff see their own market's withdrawn products; other markets' withdrawn
  // rows stay hidden exactly as they are from the public. The platform tier
  // (marketId null) sees everything.
  const rows = await (includeInactiveRequested && admin
    ? (admin.marketId === null
        ? query.orderBy(asc(products.id))
        : query
            .where(or(eq(products.active, true), and(eq(products.active, false), eq(products.marketId, admin.marketId))))
            .orderBy(asc(products.id)))
    : query.where(eq(products.active, true)).orderBy(asc(products.id)));
  const filtered = search
    ? rows.filter((row) => row.name.toLowerCase().includes(search.toLowerCase()))
    : rows;

  return json({ data: filtered.map(toProductDto), meta: { total: filtered.length } });
}
