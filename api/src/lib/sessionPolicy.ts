/**
 * How long a signed-in session lives, for customers and staff alike.
 *
 * A session ends at whichever comes first:
 *
 *  - **idle**: no activity by the person for IDLE_MINUTES. Activity is what the
 *    person does, not what the page polls. A tab left open on the order desk
 *    keeps asking for notifications, so polling cannot count as presence, or an
 *    abandoned console would stay signed in forever.
 *  - **absolute**: MAX_HOURS after sign-in, however active, so a stolen cookie
 *    has a bounded life.
 *  - **closing the browser**: the cookie carries no expiry, so the browser
 *    discards it on exit. A browser set to restore the last session can bring
 *    the cookie back; the idle rule is what still catches that.
 *
 * Closing the last tab of the shop or console is handled in the browser
 * (src/app/lib/tabSession.ts): the next visit with no other tab open ends any
 * session left behind before anything is shown.
 *
 * How the server tells activity from polling: the shop tracks the last tap,
 * key or scroll and, once that is a minute old, sends `x-mk-idle: <seconds>`
 * on every API call. The session is credited with activity at
 * `now - idle`, never later. A request without the header is a person acting
 * now. The header is the person's own browser speaking about its own session,
 * so a forged value can only keep their own session alive, which they could do
 * by tapping the screen.
 */

export const IDLE_MINUTES = 30;
export const MAX_HOURS = 12;

/** Writes to the session row are skipped unless activity moved this far. */
const TOUCH_EVERY_MS = 60_000;

export const IDLE_HEADER = 'x-mk-idle';

/**
 * Reads a stored stamp. Rows written by the app use ISO strings; rows filled by
 * the database default use `YYYY-MM-DD HH:MM:SS` in UTC with no zone marker.
 */
export function parseStamp(value: string | null | undefined): Date | null {
  if (!value) return null;
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Seconds since the person last did anything, as their browser reports it. */
export function reportedIdleSeconds(request: Request): number {
  const raw = request.headers.get(IDLE_HEADER);
  if (!raw) return 0;
  const seconds = Number.parseInt(raw, 10);
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.min(seconds, 7 * 24 * 3600);
}

export type SessionTimes = {
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
};

export type SessionVerdict =
  | { alive: false; reason: 'expired' | 'idle' }
  | { alive: true; touch: string | null };

/**
 * Is this session still alive for this request, and should its last-seen time
 * move? `touch` is the new value to store, or null when no write is needed.
 */
export function judgeSession(
  session: SessionTimes,
  request: Request,
  now = new Date(),
  opts: { passive?: boolean } = {},
): SessionVerdict {
  const expires = parseStamp(session.expiresAt);
  if (!expires || expires.getTime() <= now.getTime()) return { alive: false, reason: 'expired' };

  const lastSeen = parseStamp(session.lastSeenAt) ?? parseStamp(session.createdAt) ?? now;
  // A passive check (the live order feed re-checking itself) is never activity.
  const activeAt = opts.passive
    ? lastSeen
    : new Date(now.getTime() - reportedIdleSeconds(request) * 1000);

  // The gap is measured from the last recorded activity, before this request
  // is credited. Otherwise someone sitting down at a tab abandoned for an hour
  // would revive the session with their first tap.
  if (now.getTime() - lastSeen.getTime() > IDLE_MINUTES * 60_000) return { alive: false, reason: 'idle' };

  const latest = activeAt.getTime() > lastSeen.getTime() ? activeAt : lastSeen;

  const moved = latest.getTime() - lastSeen.getTime() >= TOUCH_EVERY_MS;
  return { alive: true, touch: moved ? latest.toISOString() : null };
}

/** The absolute end of a session that starts now. */
export function sessionDeadline(now = new Date()): string {
  return new Date(now.getTime() + MAX_HOURS * 3600_000).toISOString();
}
