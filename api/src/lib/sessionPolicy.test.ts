import { describe, expect, it } from 'vitest';
import { IDLE_MINUTES, judgeSession, parseStamp, sessionDeadline } from '@/lib/sessionPolicy';

const NOW = new Date('2026-12-13T12:00:00.000Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const req = (idleSeconds?: number) =>
  new Request('http://x/api', { headers: idleSeconds === undefined ? {} : { 'x-mk-idle': String(idleSeconds) } });
const session = (lastSeenMinutesAgo: number, expiresAt = sessionDeadline(NOW)) => ({
  createdAt: '2026-12-13 08:00:00',
  lastSeenAt: minutesAgo(lastSeenMinutesAgo),
  expiresAt,
});

describe('judgeSession', () => {
  it('keeps an active session and moves its last-seen time', () => {
    expect(judgeSession(session(5), req(), NOW)).toEqual({ alive: true, touch: NOW.toISOString() });
  });

  it('ends a session idle for longer than the limit', () => {
    expect(judgeSession(session(IDLE_MINUTES - 1), req(), NOW)).toMatchObject({ alive: true });
    expect(judgeSession(session(IDLE_MINUTES + 1), req(IDLE_MINUTES * 60 + 120), NOW)).toEqual({
      alive: false,
      reason: 'idle',
    });
  });

  it('is not revived by a fresh tap on an abandoned tab', () => {
    // Someone sits down at the screen an hour later and taps: no idle header.
    expect(judgeSession(session(60), req(), NOW)).toEqual({ alive: false, reason: 'idle' });
  });

  it('does not let polling from an idle tab count as activity', () => {
    // Last seen 10 minutes ago; a poll reports 20 minutes without a tap.
    expect(judgeSession(session(10), req(20 * 60), NOW)).toEqual({ alive: true, touch: null });
    // Twenty-five minutes later the same tab is still polling: the session is gone.
    const later = new Date(NOW.getTime() + 25 * 60_000);
    expect(judgeSession(session(10), req(45 * 60), later)).toEqual({ alive: false, reason: 'idle' });
  });

  it('credits activity at the moment the person last acted', () => {
    expect(judgeSession(session(20), req(120), NOW)).toEqual({ alive: true, touch: minutesAgo(2) });
  });

  it('ends a session at its deadline however active', () => {
    expect(judgeSession(session(0, minutesAgo(1)), req(), NOW)).toEqual({ alive: false, reason: 'expired' });
  });

  it('never extends a session on a passive check', () => {
    expect(judgeSession(session(5), req(), NOW, { passive: true })).toEqual({ alive: true, touch: null });
  });

  it('falls back to the sign-in time for sessions made before last-seen existed', () => {
    const old = { createdAt: '2026-12-13 11:00:00', lastSeenAt: null, expiresAt: sessionDeadline(NOW) };
    expect(judgeSession(old, req(), NOW)).toEqual({ alive: false, reason: 'idle' });
    const recent = { ...old, createdAt: '2026-12-13 11:50:00' };
    expect(judgeSession(recent, req(), NOW)).toMatchObject({ alive: true });
  });

  it('ignores a malformed idle header', () => {
    expect(judgeSession(session(5), req(-40), NOW)).toEqual({ alive: true, touch: NOW.toISOString() });
  });
});

describe('parseStamp', () => {
  it('reads both stored formats as UTC', () => {
    expect(parseStamp('2026-12-13 08:00:00')?.toISOString()).toBe('2026-12-13T08:00:00.000Z');
    expect(parseStamp('2026-12-13T08:00:00.000Z')?.toISOString()).toBe('2026-12-13T08:00:00.000Z');
    expect(parseStamp('nonsense')).toBeNull();
  });
});
