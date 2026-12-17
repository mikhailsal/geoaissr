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
