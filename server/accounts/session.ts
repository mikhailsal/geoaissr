import { randomBytes } from 'node:crypto';
import { fail, sha256 } from '../storage/identity.ts';
import {
  ACCOUNT_LIMIT,
  SESSION_LIMIT,
  type SessionRecord,
  type sessionStorage,
} from './session-file.ts';

export const SESSION_SECONDS = 90 * 24 * 60 * 60;
const MAX_TIMER_MS = 2_147_483_647;

function schedule(callback: () => void, delay: number) {
  const timer = setTimeout(callback, delay);
  timer.unref();
  return () => {
    clearTimeout(timer);
  };
}

interface Options {
  max?: number;
  perAccount?: number;
  ttlMs?: number;
  now?: () => number;
  schedule?: typeof schedule;
  storage?: ReturnType<typeof sessionStorage>;
}

type Records = Map<string, SessionRecord>;

class Sessions {
  // Map order is issuance order, including after a reload. Renewal replaces in place.
  private live: Records;
  // Only sessions seen by this process can have sockets here. Never serialize their tokens.
  private readonly tokens = new Map<string, string>();
  private cancel?: () => void;
  private stopped = false;
  private readonly now: () => number;
  private readonly ttl: number;

  constructor(
    private readonly onRevoke: (id: string) => void,
    private readonly options: Options,
  ) {
    this.now = options.now ?? Date.now;
    this.ttl = options.ttlMs ?? SESSION_SECONDS * 1000;
    this.live = options.storage?.load() ?? new Map();
    this.expire(this.now());
  }

  private notify(digest: string) {
    const id = this.tokens.get(digest);
    if (!id) return;
    this.tokens.delete(digest);
    try {
      this.onRevoke(id);
    } catch {
      // Keep revoking sibling sessions even if a transport close callback fails.
      console.error('Account session close callback failed.');
    }
  }

  // Persisted deadlines are authoritative even when downtime spans multiple timer slices.
  private expire(now: number) {
    this.cancel?.();
    let earliest = Infinity;
    for (const [key, entry] of this.live) {
      if (entry.expires <= now) {
        this.live.delete(key);
        this.notify(key);
      } else earliest = Math.min(earliest, entry.expires);
    }
    if (earliest === Infinity || this.stopped) return;
    this.cancel = (this.options.schedule ?? schedule)(
      () => {
        this.expire(this.now());
      },
      Math.max(1, Math.min(earliest - this.now(), MAX_TIMER_MS)),
    );
  }

  private commit(next: Records) {
    if (this.stopped) fail('write_rejected');
    const previous = this.live;
    try {
      this.options.storage?.save(next);
      this.live = next;
    } finally {
      // A directory sync may fail *after* rename. Never let a later activity write
      // reintroduce a removed session; never publish a failed issue or renewal.
      for (const key of previous.keys()) {
        if (!next.has(key)) {
          previous.delete(key);
          this.notify(key);
        }
      }
      this.expire(this.now());
    }
  }

  private record(digest: string, profileId: string, now: number) {
    const expires = now + this.ttl;
    const storage = this.options.storage;
    const seal = storage
      ? (storage.seal(digest, profileId, expires) ?? fail('write_rejected'))
      : '';
    return { digest, profileId, expires, seal };
  }

  issue(profileId: string, replace?: string) {
    const now = this.now();
    this.expire(now);
    const next = new Map(this.live);
    if (replace) next.delete(sha256(replace));
    const own = Array.from(next.values()).filter((entry) => entry.profileId === profileId);
    if (own.length >= (this.options.perAccount ?? ACCOUNT_LIMIT) && own[0])
      next.delete(own[0].digest);
    const oldest = next.keys().next().value;
    if (next.size >= (this.options.max ?? SESSION_LIMIT) && oldest) next.delete(oldest);
    const id = randomBytes(32).toString('hex');
    const digest = sha256(id);
    next.set(digest, this.record(digest, profileId, now));
    this.commit(next);
    this.tokens.set(digest, id);
    return id;
  }

  revoke(id: string) {
    const next = new Map(this.live);
    if (next.delete(sha256(id))) this.commit(next);
  }

  revokeAll(profileId: string) {
    const next = new Map(this.live);
    for (const [key, entry] of next) if (entry.profileId === profileId) next.delete(key);
    if (next.size !== this.live.size) this.commit(next);
  }

  lookup(id: string) {
    const digest = sha256(id);
    const entry = this.live.get(digest);
    if (!entry || this.stopped) return undefined;
    const now = this.now();
    if (entry.expires <= now) {
      this.expire(now);
      return undefined;
    }
    this.tokens.set(digest, id);
    return entry.profileId;
  }

  renew(id: string) {
    const now = this.now();
    const digest = sha256(id);
    const entry = this.live.get(digest);
    if (!entry || this.stopped) return false;
    if (entry.expires <= now) {
      this.expire(now);
      return false;
    }
    const storage = this.options.storage;
    if (storage && storage.seal(digest, entry.profileId, entry.expires) !== entry.seal)
      return false;
    const next = new Map(this.live);
    next.set(digest, this.record(digest, entry.profileId, now));
    this.commit(next);
    return true;
  }

  stop() {
    this.stopped = true;
    this.cancel?.();
  }
}

export function createSessions(onRevoke: (sessionId: string) => void, options: Options = {}) {
  return new Sessions(onRevoke, options);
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
