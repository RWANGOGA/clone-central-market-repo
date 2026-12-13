import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/db';
import { carts } from '@/db/schema';
import { hashToken, readCookie } from '@/lib/customerAuth';
import { getCurrentCustomer } from '@/lib/customerSession';

/**
 * The cart, if it belongs to the signed-in customer making this request.
 *
 * Baskets are for account holders only, so the market always knows who is
 * shopping. Two proofs are required together: the cart's own HttpOnly token
 * (this browser created it) and a customer session whose account owns it. A
 * cart created before accounts were required carries no owner; the first
 * signed-in customer holding its token claims it.
 */
export async function requireCart(request: Request, cartId: number) {
  const token = readCookie(request.headers.get('cookie'), 'mk_cart');
  if (!token) return null;

  const customer = await getCurrentCustomer(request);
  if (!customer) return null;

  const cart = await db.query.carts.findFirst({
    where: and(eq(carts.id, cartId), eq(carts.ownerTokenHash, hashToken(token))),
  });
  if (!cart) return null;

  if (cart.customerId === customer.id) return cart;
  if (cart.customerId !== null) return null;

  const [claimed] = await db
    .update(carts)
    .set({ customerId: customer.id })
    .where(and(eq(carts.id, cart.id), isNull(carts.customerId)))
    .returning();
  return claimed ?? null;
}
