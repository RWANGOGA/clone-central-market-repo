import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { products } from '@/db/schema';
import { error, json, toProductDto } from '@/lib/http';
import { requireAdmin } from '@/lib/catalogue';
import { isInOtherMarket } from '@/lib/marketScope';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const { id } = await params;
  const key = Number(id);

  const row = Number.isInteger(key)
    ? await db.query.products.findFirst({ where: eq(products.id, key) })
    : await db.query.products.findFirst({ where: eq(products.slug, id) });

  if (!row) return error(`Product "${id}" not found`, 404);

  // A withdrawn product is not part of the public catalogue. Only staff of the
  // market that owns it (or the platform tier) may still open it by id/slug.
  if (!row.active) {
    const admin = await requireAdmin(request);
    if (!admin || isInOtherMarket(admin, row.marketId ?? null)) {
      return error(`Product "${id}" not found`, 404);
    }
  }

  return json({ data: toProductDto(row) });
}
