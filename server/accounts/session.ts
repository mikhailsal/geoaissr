import { randomBytes } from 'node:crypto';

export const SESSION_SECONDS = 14 * 24 * 60 * 60;

export function createSessions(
  onRevoke: (sessionId: string) => void,
  { max = 4096, perAccount = 12, ttlMs = SESSION_SECONDS * 1000, now = Date.now } = {},
) {
  const live = new Map<
    string,
    { profileId: string; expires: number; timer: ReturnType<typeof setTimeout> }
  >();

  function revoke(id: string) {
    const entry = live.get(id);
    if (!entry) return;
    live.delete(id);
    clearTimeout(entry.timer);
    try {
      onRevoke(id);
    } catch {
      // Keep revoking sibling sessions even if a transport close callback fails.
      console.error('Account session close callback failed.');
    }
  }

  function revokeAll(profileId: string) {
    for (const [id, entry] of live) if (entry.profileId === profileId) revoke(id);
  }

  function issue(profileId: string) {
    const own = Array.from(live).filter(([, entry]) => entry.profileId === profileId);
    if (own.length >= perAccount && own[0]) revoke(own[0][0]);
    const oldest = live.keys().next().value;
    if (live.size >= max && oldest) revoke(oldest);
    const id = randomBytes(32).toString('hex');
    const timer = setTimeout(() => {
      revoke(id);
    }, ttlMs);
    timer.unref();
    live.set(id, { profileId, expires: now() + ttlMs, timer });
    return id;
  }

  function lookup(id: string) {
    const entry = live.get(id);
    if (!entry) return undefined;
    if (entry.expires > now()) return entry.profileId;
    revoke(id);
    return undefined;
  }

  return { issue, revoke, revokeAll, lookup };
}

function name(secure: boolean) {
  return secure ? '__Host-geoaissr_account' : 'geoaissr_account';
}

export function sessionCookie(id: string, secure: boolean) {
  return `${name(secure)}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${id ? SESSION_SECONDS : 0}${secure ? '; Secure' : ''}`;
}

export function readSession(req: Request, secure: boolean) {
  const prefix = `${name(secure)}=`;
  const matches = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(prefix));
  const id = matches.length === 1 ? matches[0]?.slice(prefix.length) : undefined;
  return id && /^[0-9a-f]{64}$/.test(id) ? id : undefined;
}
