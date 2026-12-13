import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { carts, cartItems, orderItems, orderStatusEvents, orders, products, nowText } from '@/db/schema';
import { error, json } from '@/lib/http';
import { csrfCheck } from '@/lib/security';
import { checkLocation } from '@/lib/locationGuard';
import { recordMovement } from '@/lib/stockLedger';
import { publishOrderEvent } from '@/lib/orderEvents';
import { StockConflict } from '@/lib/stockErrors';
import { createOrderSchema, type GuestShipping } from '@/lib/orderInput';
import { getCurrentCustomer } from '@/lib/customerSession';
import { requireCart } from '@/lib/cartOwnership';
import { allow } from '@/lib/rateLimit';
import { getClientIp } from '@/lib/clientIp';
import { priceCart } from '@/lib/pricing';
import {
  PromoError,
  claimPromo,
  evaluatePromo,
  findPromoForUpdate,
  normalizePromoCode,
} from '@/lib/promotions';
import { createCustomerNotification, createSystemNotification } from '@/lib/notifications';



function makeReference() {
  return `GRC-${randomBytes(5).toString('hex').toUpperCase()}`;
}

export async function POST(request: Request) {
  const blocked = csrfCheck(request);
  if (blocked) return blocked;
  const parsed = createOrderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? 'Invalid payload', 422);

  const { cartId, shipping: guestShipping } = parsed.data;
  const promoCode = parsed.data.promoCode ? normalizePromoCode(parsed.data.promoCode) : null;
  if (parsed.data.promoCode && !promoCode) return error('Enter a valid promo code.', 422);
  // Orders come from account holders only, so the market knows who it is
  // delivering to and every order sits in someone's history.
  const customer = await getCurrentCustomer(request);
  if (!customer) return error('Sign in to place an order.', 401);

  const cartOwner = await requireCart(request, cartId);
  if (!cartOwner) return error('Cart not found', 404);

  // A saved address is often for someone else, so the customer may send a
  // shipping block; without one their profile address is used. Either way the
  // chain is validated below.
  const address = guestShipping
    ? normalizeGuestAddress(guestShipping)
    : {
        fullName: customer.fullName,
        phone: customer.phone,
        address: customer.address,
        region: customer.region,
        district: customer.district,
        county: customer.county,
        subCounty: customer.subCounty,
        parish: customer.parish,
        village: customer.village,
        placeId: customer.placeId,
      };

  // Every order is traced to its village (LC1), so the chain must reach it.
  const checked = await checkLocation(address, { requireVillage: true });
  if (!checked.ok) return json({ error: checked.message, conflict: { level: checked.level } }, { status: 422 });
  const { ok: _ok, ...location } = checked;

  const ip = getClientIp(request);
  if (ip && !(await allow(`order-create-ip:${ip}`, 10, 60 * 60))) {
    return error('Too many order attempts. Try again later.', 429);
  }

  const reference = makeReference();

  let result: {
    order: typeof orders.$inferSelect;
    subtotal: number;
    discount: number;
    promoCode: string | null;
    shipping: number;
    tax: number;
    total: number;
    stockDrawnDown: { productId: number; quantity: number }[];
  };
  try {
    result = await db.transaction(async (tx) => {
      // This compare-and-set is the first statement in the transaction. It both
      // freezes the cart and ensures parallel requests cannot consume it twice.
      const [lockedCart] = await tx.update(carts)
        .set({ status: 'checkout', updatedAt: nowText })
        .where(and(eq(carts.id, cartId), eq(carts.status, 'active'), eq(carts.ownerTokenHash, cartOwner.ownerTokenHash!)))
        .returning({ id: carts.id });
      if (!lockedCart) throw new Error('CART_ALREADY_USED');

      const items = await tx.select({
        productId: cartItems.productId,
        quantity: cartItems.quantity,
        priceValue: products.priceValue,
        name: products.name,
        active: products.active,
        marketId: products.marketId,
      }).from(cartItems)
        .innerJoin(products, eq(products.id, cartItems.productId))
        .where(eq(cartItems.cartId, cartId));
      if (items.length === 0) throw new Error('CART_EMPTY');
      const inactive = items.find((item) => !item.active);
      if (inactive) throw new Error(`PRODUCT_INACTIVE:${inactive.name}`);

      // One order, one market. The alternative is a single reference whose
      // money, stock and delivery belong to two markets at once, and neither
      // market's admin could then be shown a complete picture of it.
      const inMarkets = [...new Set(items.map((item) => item.marketId))];
      if (inMarkets.length > 1) throw new Error('MIXED_MARKETS');
      // A product with no market is a row the seeder has not claimed yet; it
      // cannot be sold, because nobody would be responsible for delivering it.
      const [marketId] = inMarkets;
      if (marketId == null) throw new Error('UNCLAIMED_PRODUCT');

      const subtotal = items.reduce((sum, item) => sum + item.priceValue * item.quantity, 0);

      // The code is priced against what the cart holds right now, not what the
      // browser remembered, and the redemption is claimed in this transaction.
      let discount = 0;
      let appliedPromo: string | null = null;
      if (promoCode) {
        const promo = await findPromoForUpdate(tx, promoCode);
        if (!promo) throw new PromoError('That promo code was not found.');
        // A market's discount is its own to give. Null is a platform code, which
        // any market may honour because the platform paid for it.
        if (promo.marketId !== null && promo.marketId !== marketId) {
          throw new PromoError('That promo code is not valid in the market you are ordering from.');
        }
        const evaluation = evaluatePromo(promo, subtotal);
        if ('reason' in evaluation) throw new PromoError(evaluation.reason);
        await claimPromo(tx, promo, customer.id, address.phone);
        discount = evaluation.discount;
        appliedPromo = promo.code;
      }

      const pricing = priceCart(subtotal, discount);
      const { shipping, tax, total } = pricing;

      for (const item of items) {
        try {
          await recordMovement({
            productId: item.productId,
            delta: -item.quantity,
            reason: 'sale',
            reference,
            actorLabel: 'customer',
          }, tx);
        } catch (err) {
          if (!(err instanceof StockConflict)) throw err;
          throw new StockConflict(item.productId, item.name);
        }
      }

      const [order] = await tx.insert(orders).values({
        reference,
        customerId: customer.id,
        cartId,
        marketId,
        trackingTokenHash: null,
        status: 'pending',
        updatedAt: nowText,
        subtotal,
        discount,
        promoCode: appliedPromo,
        shipping,
        tax,
        total,
        customerName: address.fullName,
        phone: address.phone,
        region: location.region,
        district: location.district,
        county: location.county,
        subCounty: location.subCounty,
        parish: location.parish,
        village: location.village,
        placeId: location.placeId,
        shippingAddress: { ...address, ...location },
      }).returning();

      await tx.insert(orderItems).values(items.map((line) => ({
        orderId: order.id,
        productId: line.productId,
        name: line.name,
        priceValue: line.priceValue,
        quantity: line.quantity,
        lineTotal: line.priceValue * line.quantity,
      })));
      await tx.insert(orderStatusEvents).values({
        orderId: order.id,
        fromStatus: null,
        toStatus: 'pending',
        note: 'Order placed',
        changedByEmail: 'customer',
      });
      await tx.update(carts).set({ status: 'converted', updatedAt: nowText })
        .where(and(eq(carts.id, cartId), eq(carts.status, 'checkout')));

      return {
        order,
        subtotal,
        discount,
        promoCode: appliedPromo,
        shipping,
        tax,
        total,
        stockDrawnDown: items.map((line) => ({ productId: line.productId, quantity: line.quantity })),
      };
    });
  } catch (err) {
    if (err instanceof StockConflict) {
      return json({
        error: `${err.productName} sold out while the order was being placed. Stock is unchanged.`,
        conflict: { productId: err.productId, product: err.productName },
      }, { status: 409 });
    }
    if (err instanceof Error && err.message === 'CART_ALREADY_USED') return error('Cart is no longer active', 409);
    if (err instanceof Error && err.message === 'CART_EMPTY') return error('Cart is empty', 422);
    if (err instanceof Error && err.message === 'MIXED_MARKETS') {
      return error('One order can only come from one market. Empty the basket and order them separately.', 422);
    }
    if (err instanceof Error && err.message === 'UNCLAIMED_PRODUCT') {
      // Never shown to a customer in practice; said plainly in case it is,
      // because "unavailable" would send them looking for a different shop.
      return error('One of the items in your basket is not on sale yet. Remove it and try again.', 409);
    }
    if (err instanceof Error && err.message.startsWith('PRODUCT_INACTIVE:')) {
      return error(`${err.message.slice('PRODUCT_INACTIVE:'.length)} is no longer available`, 409);
    }
    if (err instanceof PromoError) return error(err.message, 422);
    throw err;
  }

  const created = result.order;
  publishOrderEvent({
    type: 'order.created', id: created.id, reference: created.reference, from: null,
    to: created.status, total: created.total, currency: created.currency,
    marketId: created.marketId ?? null,
    region: created.region, district: created.district, customerName: created.customerName,
    at: created.createdAt,
  });

  // Stock is reserved now, so the order is real even before payment. Signed-in
  // customers get an inbox entry; guests track by reference. This runs after the
  // transaction has committed, so a failure here must not turn an order that
  // already exists into a 500 the buyer would retry (and then earn a 409 from).
  if (created.customerId) {
    try {
      await createCustomerNotification({
        customerId: created.customerId,
        type: 'order',
        title: 'Order received',
        message: `Order ${created.reference} was received. Complete payment to start fulfilment.`,
      });
    } catch (err) {
      console.error('order notification failed', created.reference, err);
    }
  }

  // A notice for the market as well as the live feed: the feed only reaches a
  // console that is open right now.
  try {
    await createSystemNotification({
      marketId: created.marketId ?? null,
      type: 'order',
      title: `New order ${created.reference}`,
      message: `${created.customerName ?? 'A customer'} ordered ${created.currency} ${created.total.toLocaleString('en-US')} for ${[created.district, created.region].filter(Boolean).join(', ')}. Waiting for payment or cash on delivery.`,
    });
  } catch (err) {
    console.error('staff order notice failed', created.reference, err);
  }

  return json({
    data: { id: created.id, reference: created.reference, status: created.status, total: created.total, currency: created.currency },
    totals: {
      subtotal: result.subtotal,
      discount: result.discount,
      promoCode: result.promoCode,
      shipping: result.shipping,
      tax: result.tax,
      total: result.total,
    },
    meta: { stockDrawnDown: result.stockDrawnDown },
  }, { status: 201 });
}

function normalizeGuestAddress(input: GuestShipping) {
  return {
    ...input,
    district: input.district ?? null,
    county: input.county ?? null,
    subCounty: input.subCounty ?? null,
    parish: input.parish ?? null,
    village: input.village ?? null,
    placeId: input.placeId ?? null,
  };
}
