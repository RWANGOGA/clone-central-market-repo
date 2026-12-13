import { API_BASE } from './apiBase';

/**
 * When did the person last do something?
 *
 * The server ends a session after a stretch of inactivity
 * (api/src/lib/sessionPolicy.ts). It cannot tell a tap from a timer: the order
 * desk polls for notifications every 45 seconds whether anyone is there or
 * not. So the shop tells it. Once the last tap, key, scroll or wheel is a
 * minute old, every API call carries `x-mk-idle: <seconds>`, and the server
 * credits activity only up to that moment. An abandoned tab keeps polling and
 * still times out.
 *
 * Requests made while the person is active carry no header at all, so they
 * stay "simple" cross-origin requests and cost no extra preflight.
 */

const REPORT_AFTER_SECONDS = 60;
let lastActivity = Date.now();
let installed = false;

export function idleSeconds(now = Date.now()): number {
  return Math.max(0, Math.floor((now - lastActivity) / 1000));
}

function isApiRequest(url: string): boolean {
  if (API_BASE) return url.startsWith(`${API_BASE}/api/`);
  if (url.startsWith('/api/')) return true;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

export function installActivityTracking(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const mark = () => {
    lastActivity = Date.now();
  };
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
    window.addEventListener(type, mark, { passive: true, capture: true });
  }

  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const idle = idleSeconds();
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (idle < REPORT_AFTER_SECONDS || !isApiRequest(url)) return original(input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set('x-mk-idle', String(idle));
    return original(input, { ...init, headers });
  };
}
