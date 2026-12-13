import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findFirst, update, getCurrentCustomer } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  getCurrentCustomer: vi.fn(),
}));

vi.mock('@/db', () => ({ db: { query: { carts: { findFirst } }, update } }));
vi.mock('@/lib/customerSession', () => ({ getCurrentCustomer }));

import { requireCart } from './cartOwnership';

const withToken = () => new Request('http://localhost', { headers: { cookie: 'mk_cart=browser-token' } });

beforeEach(() => {
  findFirst.mockReset();
  update.mockReset();
  getCurrentCustomer.mockReset();
});

describe('cart ownership', () => {
  it('gives a visitor who is not signed in no cart, even with the right token', async () => {
    getCurrentCustomer.mockResolvedValue(null);
    expect(await requireCart(withToken(), 4)).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("refuses another customer's cart", async () => {
    getCurrentCustomer.mockResolvedValue({ id: 7 });
    findFirst.mockResolvedValue({ id: 4, customerId: 9 });
    expect(await requireCart(withToken(), 4)).toBeNull();
    expect(update).not.toHaveBeenCalled();
  });

  it('returns the cart to the customer who owns it', async () => {
    getCurrentCustomer.mockResolvedValue({ id: 7 });
    findFirst.mockResolvedValue({ id: 4, customerId: 7 });
    expect(await requireCart(withToken(), 4)).toMatchObject({ id: 4, customerId: 7 });
  });

  it('lets the signed-in holder claim a cart that predates accounts', async () => {
    getCurrentCustomer.mockResolvedValue({ id: 7 });
    findFirst.mockResolvedValue({ id: 4, customerId: null });
    update.mockReturnValue({ set: () => ({ where: () => ({ returning: async () => [{ id: 4, customerId: 7 }] }) }) });
    expect(await requireCart(withToken(), 4)).toMatchObject({ customerId: 7 });
  });
});
