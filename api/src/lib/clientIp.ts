import { isIP } from 'node:net';

/**
 * The address of the client that reached our trusted reverse proxy.
 *
 * Proxy headers are only read when TRUST_PROXY=true, i.e. when the app is
 * reachable exclusively through a proxy we control (nginx in docker-compose,
 * Render's edge in production).
 *
 * The LEFTMOST X-Forwarded-For entry must never be used: it is whatever the
 * client typed. nginx's `$proxy_add_x_forwarded_for` and Render's edge both
 * APPEND the real peer address, so a request sent with
 * `X-Forwarded-For: 1.2.3.4` arrives as `1.2.3.4, <real ip>`. Reading the first
 * hop let anyone rotate a fake address per request and walk straight through
 * every IP rate limit (login, signup, orders, promo codes).
 *
 * The trustworthy entry is the one our own proxy wrote: counted from the RIGHT.
 * TRUSTED_PROXY_HOPS says how many proxies we run in front of the app
 * (default 1). With two (e.g. a CDN in front of nginx) set it to 2.
 */
export function getClientIp(request: Request): string | null {
  if (process.env.TRUST_PROXY !== 'true') return null;

  const hops = trustedHops();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const chain = forwarded
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    const candidate = chain.length >= hops ? chain[chain.length - hops] : undefined;
    const valid = normalise(candidate);
    if (valid) return valid;
  }

  // nginx overwrites X-Real-IP with $remote_addr, so it is only a fallback for
  // a proxy that does not send X-Forwarded-For at all.
  return normalise(request.headers.get('x-real-ip'));
}

function trustedHops(): number {
  const raw = Number(process.env.TRUSTED_PROXY_HOPS ?? '1');
  return Number.isInteger(raw) && raw >= 1 && raw <= 5 ? raw : 1;
}

/** Only syntactically valid IPv4/IPv6 addresses become rate-limit keys. */
function normalise(value: string | null | undefined): string | null {
  if (!value) return null;
  let ip = value.trim();
  // "[::1]:1234" and "1.2.3.4:5678" forms.
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) ip = bracketed[1];
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.slice(0, ip.lastIndexOf(':'));
  if (ip.length > 64 || isIP(ip) === 0) return null;
  return ip.toLowerCase();
}

/**
 * A rate-limit key for when the caller's address is unknown (TRUST_PROXY off,
 * or a malformed header). Limits must never silently switch off in that case;
 * they fall back to one shared bucket, which is strict but safe.
 */
export function clientKey(request: Request): string {
  return getClientIp(request) ?? 'unknown';
}
