import { describe, expect, it, vi } from 'vitest';

const { requireCart } = vi.hoisted(() => ({ requireCart: vi.fn() }));
vi.mock('@/lib/cartOwnership', () => ({ requireCart }));
vi.mock('@/lib/cart', () => ({ loadCart: vi.fn() }));
const { insert } = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock('@/db', () => ({ db: { insert } }));
const { getCurrentCustomer } = vi.hoisted(() => ({ getCurrentCustomer: vi.fn() }));
vi.mock('@/lib/customerSession', () => ({ getCurrentCustomer }));

import { GET, PATCH, POST } from './route';

describe('cart ownership and checkout freeze', () => {
  it('returns 404 when a cart does not belong to this cookie', async () => {
    requireCart.mockResolvedValue(null);
    const response = await GET(new Request('http://localhost/api/cart?cartId=4'));

    expect(response.status).toBe(404);
  });

  it('does not permit cart changes after checkout has started', async () => {
    requireCart.mockResolvedValue({ id: 4, status: 'checkout' });
    const response = await PATCH(new Request('http://localhost/api/cart', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cartId: 4, productId: 2, quantity: 1 }),
    }));

    expect(response.status).toBe(409);
  });

  it('refuses to start a basket for a visitor who is not signed in', async () => {
    getCurrentCustomer.mockResolvedValue(null);
    const response = await POST(new Request('http://localhost/api/cart', { method: 'POST' }));

    expect(response.status).toBe(401);
    expect(insert).not.toHaveBeenCalled();
  });
});
