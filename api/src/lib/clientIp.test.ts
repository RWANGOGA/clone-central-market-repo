import { afterEach, describe, expect, it } from 'vitest';
import { clientKey, getClientIp } from './clientIp';

afterEach(() => {
  delete process.env.TRUST_PROXY;
  delete process.env.TRUSTED_PROXY_HOPS;
});

function req(headers: Record<string, string>) {
  return new Request('http://localhost', { headers });
}

describe('trusted proxy client IP handling', () => {
  it('uses the hop appended by our proxy, not the client-supplied first hop', () => {
    process.env.TRUST_PROXY = 'true';
    // Client sent "X-Forwarded-For: 198.51.100.2"; nginx appended the real peer.
    expect(getClientIp(req({ 'x-forwarded-for': '198.51.100.2, 203.0.113.9' }))).toBe('203.0.113.9');
  });

  it('cannot be steered by rotating a forged first hop', () => {
    process.env.TRUST_PROXY = 'true';
    const a = getClientIp(req({ 'x-forwarded-for': '1.1.1.1, 203.0.113.9' }));
    const b = getClientIp(req({ 'x-forwarded-for': '2.2.2.2, 203.0.113.9' }));
    expect(a).toBe(b);
  });

  it('honours TRUSTED_PROXY_HOPS for a chain of proxies we run', () => {
    process.env.TRUST_PROXY = 'true';
    process.env.TRUSTED_PROXY_HOPS = '2';
    expect(getClientIp(req({ 'x-forwarded-for': '9.9.9.9, 203.0.113.9, 10.0.0.4' }))).toBe('203.0.113.9');
  });

  it('rejects values that are not IP addresses', () => {
    process.env.TRUST_PROXY = 'true';
    expect(getClientIp(req({ 'x-forwarded-for': 'not-an-ip' }))).toBeNull();
  });

  it('ignores forwarded headers when proxy trust is not enabled', () => {
    expect(getClientIp(req({ 'x-forwarded-for': '198.51.100.2' }))).toBeNull();
    expect(clientKey(req({ 'x-forwarded-for': '198.51.100.2' }))).toBe('unknown');
  });
});
