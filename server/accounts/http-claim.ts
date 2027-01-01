import { wire } from '../../shared/i18n/wire.ts';
import { createHmac, randomBytes } from 'node:crypto';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import { DiagnosticsRequired, type Enrollment } from './store.ts';
import { HttpError } from './http-request.ts';

const lifetime = 15 * 60;
const limit = 1024;
const stale = () => new HttpError(409, wire.en.claimExpired);

export class PendingClaim extends DiagnosticsRequired {
  constructor(
    readonly claimChallenge: string,
    readonly cookie: string,
  ) {
    super();
  }
}

function readCookie(req: Request, name: string) {
  const matches = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`${name}=`));
  return matches.length === 1 ? (matches[0]?.slice(name.length + 1) ?? '') : '';
}

interface Attempt {
  expires: number;
  profileId: string;
}

// A shared HttpOnly cookie tracks even an anonymous browser's latest attempt.
// The form holds a separate proof, bound to the exact inputs and real session.
// Never keep the proposed password or expose a session token in the response.
export class Claims {
  private readonly attempts = new Map<string, Attempt>();
  private readonly key = randomBytes(32);
  constructor(private readonly now: () => number = Date.now) {}

  private issue(
    name: string,
    secure: boolean,
    profileId: string,
    sign: (id: string, profileId: string) => string,
  ): never {
    const now = this.now();
    for (const [id, attempt] of this.attempts) {
      if (attempt.expires > now && this.attempts.size < limit) break;
      this.attempts.delete(id);
    }
    const id = randomBytes(32).toString('hex');
    this.attempts.set(id, { profileId, expires: now + lifetime * 1000 });
    const cookie = `${name}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${lifetime}${secure ? '; Secure' : ''}`;
    throw new PendingClaim(sign(id, profileId), cookie);
  }

  request(req: Request, secure: boolean) {
    const name = secure ? '__Host-geoaissr_claim' : 'geoaissr_claim';
    const id = readCookie(req, name);
    const invalidate = () => this.attempts.delete(id);
    const authorize = (
      input: Enrollment,
      proof: unknown,
      sessionId: string | undefined,
      current: () => boolean,
    ) => {
      const { code, login, password, bootstrap, nick, invite } = input;
      const sign = (key: string, profileId: string) =>
        createHmac('sha256', this.key)
          .update(
            JSON.stringify([
              key,
              sessionId,
              profileId,
              code,
              login,
              password,
              bootstrap,
              nick,
              invite,
            ]),
          )
          .digest('hex');
      const pending = this.attempts.get(id);
      if (proof !== undefined && (!code || !pending || proof !== sign(id, pending.profileId)))
        throw stale();
      // Recheck under the registry write lock after asynchronous password hashing.
      return (profile: StoredProfile) => {
        if (!current()) throw stale();
        if (proof === undefined) {
          if (profile.diagnosticsAccepted) return;
          if (input.diagnosticsAccepted) throw stale();
          this.issue(name, secure, profile.profileId, sign);
        }
        if (
          !pending ||
          pending.profileId !== profile.profileId ||
          this.attempts.get(id) !== pending ||
          pending.expires <= this.now()
        )
          throw stale();
      };
    };
    return { invalidate, authorize };
  }
}
