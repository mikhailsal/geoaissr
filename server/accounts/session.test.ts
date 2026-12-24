import { expect, test } from 'bun:test';
import { createSessions, readSession, sessionCookie } from './session.ts';

test('session caps evict the oldest matching session and notify once on expiry', () => {
  let time = 0;
  const closed: string[] = [];
  const sessions = createSessions((id) => closed.push(id), {
    max: 3,
    perAccount: 2,
    ttlMs: 1000,
    now: () => time,
  });
  const a1 = sessions.issue('a');
  const b = sessions.issue('b');
  const a2 = sessions.issue('a');
  const a3 = sessions.issue('a');
  expect(closed).toEqual([a1]);
  const c = sessions.issue('c');
  expect(closed).toEqual([a1, b]);
  sessions.revokeAll('a');
  expect(closed).toEqual([a1, b, a2, a3]);
  expect(sessions.lookup(c)).toBe('c');
  time = 1000;
  expect(sessions.lookup(c)).toBeUndefined();
  expect(sessions.lookup(c)).toBeUndefined();
  expect(closed).toEqual([a1, b, a2, a3, c]);
});

test('HTTPS uses a host-only secure cookie; ambiguous or wrong-mode cookies are ignored', () => {
  const id = 'a'.repeat(64);
  const header = sessionCookie(id, true);
  expect(header).toContain('HttpOnly');
  expect(header).toContain('SameSite=Lax');
  expect(header).toContain('Secure');
  expect(header).not.toContain('Domain=');
  const cookie = header.split(';')[0] ?? '';
  const req = (value: string) =>
    new Request('https://example.test', { headers: { cookie: value } });
  expect(readSession(req(cookie), true)).toBe(id);
  expect(readSession(req(cookie), false)).toBeUndefined();
  expect(readSession(req(`${cookie}; ${cookie}`), true)).toBeUndefined();
});

const day = 86_400_000;

// Value: protects=idle expiry and the last accepted action; fails_when=polls renew or expired tokens revive;
// why_new=absolute, per-device boundaries; seam=injected clock; no_claim=browser visibility.
test('only explicit activity slides the 90-day window for that session', () => {
  let now = 123;
  const sessions = createSessions(() => {}, { now: () => now });
  const a = sessions.issue('player');
  const b = sessions.issue('player');
  expect(sessionCookie(a, false)).toContain('Max-Age=7776000');
  now += 89 * day;
  expect(sessions.lookup(b)).toBe('player');
  expect(sessions.renew(a)).toBe(true);
  now += day - 1;
  expect(sessions.lookup(b)).toBe('player');
  now++;
  expect(sessions.renew(b)).toBe(false);
  expect(sessions.lookup(b)).toBeUndefined();
  now += day;
  expect(sessions.lookup(a)).toBe('player');
  now += 88 * day - 1;
  expect(sessions.lookup(a)).toBe('player');
  now++;
  expect(sessions.renew(a)).toBe(false);
  expect(sessions.lookup(a)).toBeUndefined();
});

// Value: protects=idle socket expiry; fails_when=a native timer overflows or an obsolete timer revokes early;
// why_new=the new lifetime exceeds signed 32-bit milliseconds; seam=manual timer; no_claim=wall clock waits.
test('long timers recheck the latest deadline and revoke without a request', () => {
  let now = 0;
  let step: () => void = () => {
    throw new Error('Missing timer');
  };
  const closed: string[] = [];
  const sessions = createSessions((id) => closed.push(id), {
    now: () => now,
    schedule(callback, delay) {
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(2_147_483_647);
      step = () => {
        now += delay;
        callback();
      };
      return () => {};
    },
  });
  const token = sessions.issue('player');
  step();
  expect(closed).toEqual([]);
  const renewed = now;
  expect(sessions.renew(token)).toBe(true);
  for (let i = 0; i < 8 && closed.length === 0; i++) step();
  expect(closed).toEqual([token]);
  expect(now).toBe(renewed + 90 * day);
});

// Value: protects=oldest-issued caps; fails_when=activity changes eviction order;
// why_new=renewed sessions did not exist; seam=injected clock; no_claim=restart.
test('activity cannot move a session to the back of either eviction queue', () => {
  let now = 0;
  const sessions = createSessions(() => {}, { max: 3, perAccount: 2, now: () => now });
  const first = sessions.issue('player');
  const other = sessions.issue('host');
  const second = sessions.issue('player');
  now++;
  expect(sessions.renew(first)).toBe(true);
  sessions.issue('player');
  expect(sessions.renew(first)).toBe(false);
  expect(sessions.renew(other)).toBe(true);
  sessions.issue('owner');
  expect(sessions.renew(other)).toBe(false);
  expect(sessions.lookup(second)).toBe('player');
  sessions.stop();
});
