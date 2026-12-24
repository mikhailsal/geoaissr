import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { starterAvatar } from '../../shared/avatar-starter.ts';
import { storedProfileSchema, type StoredProfile } from '../../shared/storage-schemas.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import { canonicalLogin, type Credential, type Registry } from './store-schema.ts';

export type Account = {
  profileId: string;
  login: string;
  nick: string;
  color: StoredProfile['color'];
  canHost: boolean;
  isOwner: boolean;
};
export class DiagnosticsRequired extends Error {}

export type Enrollment = {
  diagnosticsAccepted?: boolean;
  login: string;
  password: string;
  code?: string;
  invite?: string;
  nick?: string;
  bootstrap?: string;
};
const DAY = 86_400_000;
const hashOptions = { algorithm: 'argon2id', memoryCost: 19456, timeCost: 2 } as const;
let hashing = 0;
function denied(): never {
  throw new Error('Account operation denied.');
}
function loginKey(raw: string): string {
  if (typeof raw !== 'string' || raw.length > 80) denied();
  const key = raw.trim().normalize('NFC').toLowerCase();
  if (!canonicalLogin.safeParse(key).success) denied();
  return key;
}
function passwordCheck(value: string): void {
  if (typeof value !== 'string' || value.length < 8 || value.length > 256) denied();
}
async function bounded<T>(fn: () => Promise<T>): Promise<T> {
  if (hashing >= 4) denied();
  hashing++;
  try {
    return await fn();
  } finally {
    hashing--;
  }
}
function hash(value: string): Promise<string> {
  passwordCheck(value);
  return bounded(() => Bun.password.hash(value, hashOptions));
}
function verify(value: string, stored: string): Promise<boolean> {
  passwordCheck(value);
  return bounded(() => Bun.password.verify(value, stored, 'argon2id'));
}
function digest(token: string): string {
  if (typeof token !== 'string' || !token.length || token.length > 256) denied();
  return createHash('sha256').update(token).digest('hex');
}
function account(record: Credential, profile: StoredProfile): Account {
  const { profileId, login, canHost, isOwner } = record;
  return { profileId, login, canHost, isOwner, nick: profile.nick, color: profile.color };
}
function requireAccount(registry: Registry, id: string): Credential {
  return registry.accounts.find((a) => a.profileId === id) ?? denied();
}
function grant(registry: Registry, kind: 'resets' | 'invites', token: string) {
  const key = digest(token);
  return registry[kind].find((g) => g.digest === key && g.expires > Date.now()) ?? denied();
}

export class AccountStore {
  private readonly bootstrapDigest: string | undefined;
  constructor(
    private readonly profiles: ProfileStore,
    bootstrapToken: string,
  ) {
    if (bootstrapToken) {
      profiles.registerPrivateToken(bootstrapToken);
      this.bootstrapDigest = digest(bootstrapToken);
    }
  }
  get(profileId: string): Account | undefined {
    const cred = this.profiles.accountRecords().find((a) => a.profileId === profileId);
    const profile = this.profiles.getById(profileId);
    return cred && profile && account(cred, profile);
  }
  hasAccepted(profileId: string) {
    return this.profiles.getById(profileId)?.diagnosticsAccepted === true;
  }
  acceptDiagnostics(profileId: string, canCommit: () => boolean) {
    return this.profiles.acceptDiagnostics(profileId, canCommit);
  }
  // Bind durable sessions to this exact password generation. Even a crash between
  // committing a password change and deleting sessions cannot revive an old cookie.
  sealSession(profileId: string, payload: string): string | undefined {
    const record = this.profiles.accountRecords().find((a) => a.profileId === profileId);
    return record && createHmac('sha256', record.hash).update(payload).digest('hex');
  }
  list(): Account[] {
    return this.profiles
      .accountRecords()
      .map((a) => account(a, this.profiles.getById(a.profileId) ?? denied()));
  }
  async login(login: string, password: string): Promise<Account> {
    const key = loginKey(login);
    const record = this.profiles.accountRecords().find((a) => a.login === key);
    if (!record) {
      await hash(password);
      denied();
    }
    if (!(await verify(password, record.hash))) denied();
    // A concurrent reset can finish while the verifier runs.
    const latest = this.profiles.accountRecords().find((a) => a.profileId === record.profileId);
    if (latest?.hash !== record.hash) denied();
    return account(latest, this.profiles.getById(latest.profileId) ?? denied());
  }
  private newToken(bytes: number): string {
    const token = randomBytes(bytes).toString('hex');
    this.profiles.registerPrivateToken(token);
    return token;
  }
  private ownerProof(input: Enrollment): boolean {
    if (input.bootstrap === undefined) return false;
    if (
      !this.bootstrapDigest ||
      !timingSafeEqual(Buffer.from(this.bootstrapDigest), Buffer.from(digest(input.bootstrap)))
    )
      denied();
    return true;
  }
  async enroll(
    input: Enrollment,
    authorizeClaim?: (profile: StoredProfile) => void,
  ): Promise<Account> {
    const login = loginKey(input.login);
    const isOwner = this.ownerProof(input);
    if (input.invite !== undefined && (isOwner || input.code !== undefined)) denied();
    if (!isOwner && input.code === undefined && input.invite === undefined) denied();
    const savedHash = await hash(input.password);
    return this.profiles.mutateRegistry((registry, profiles) => {
      if (registry.accounts.some((a) => a.login === login || (isOwner && a.isOwner))) denied();
      const legacy =
        input.code === undefined ? undefined : (this.profiles.getByToken(input.code) ?? denied());
      if (legacy) authorizeClaim?.(legacy);
      const ticket =
        input.invite === undefined ? undefined : grant(registry, 'invites', input.invite);
      if (ticket && !requireAccount(registry, ticket.profileId).canHost) denied();
      // Only a verified code can reuse an existing acknowledgement. Never rotate
      // that code or consume an invite separately from saving the new account.
      if (!legacy?.diagnosticsAccepted && input.diagnosticsAccepted !== true)
        throw new DiagnosticsRequired();
      if (ticket) registry.invites = registry.invites.filter((g) => g !== ticket);
      const profileId = legacy?.profileId ?? randomUUID();
      const nick = storedProfileSchema.shape.nick.safeParse(
        legacy?.nick ?? input.nick ?? login.slice(0, 20),
      );
      if (!nick.success) denied();
      const profile: StoredProfile = {
        color: 'p-1',
        role: 'guest',
        avatar: starterAvatar(profileId),
        ...legacy,
        diagnosticsAccepted: true,
        profileId,
        nick: nick.data,
        profileToken: this.newToken(16),
      };
      if (legacy) profiles[profiles.indexOf(legacy)] = profile;
      else profiles.push(profile);
      const record = {
        profileId,
        login,
        hash: savedHash,
        canHost: isOwner || legacy?.role === 'host',
        isOwner,
      };
      registry.accounts.push(record);
      return account(record, profile);
    });
  }
  setHost(actorId: string, targetId: string, canHost: boolean): Promise<void> {
    return this.profiles.mutateRegistry((r) => {
      if (!requireAccount(r, actorId).isOwner || typeof canHost !== 'boolean') denied();
      const target = requireAccount(r, targetId);
      if (!canHost && target.isOwner) denied();
      target.canHost = canHost;
      if (!canHost) r.invites = r.invites.filter((g) => g.profileId !== targetId);
    });
  }
  createInvite(actorId: string): Promise<string> {
    return this.profiles.mutateRegistry((r) => {
      if (!requireAccount(r, actorId).canHost) denied();
      r.invites = r.invites.filter((g) => g.expires > Date.now());
      if (r.invites.filter((g) => g.profileId === actorId).length >= 64) denied();
      const token = this.newToken(32);
      r.invites.push({ profileId: actorId, digest: digest(token), expires: Date.now() + DAY });
      return token;
    });
  }
  revokeInvite(actorId: string, token: string): Promise<void> {
    return this.profiles.mutateRegistry((r) => {
      const actor = requireAccount(r, actorId);
      const ticket = grant(r, 'invites', token);
      if (!actor.isOwner && (!actor.canHost || ticket.profileId !== actorId)) denied();
      r.invites = r.invites.filter((g) => g !== ticket);
    });
  }
  async changePassword(actorId: string, oldPassword: string, newPassword: string): Promise<void> {
    const actor = this.profiles.accountRecords().find((a) => a.profileId === actorId) ?? denied();
    if (!(await verify(oldPassword, actor.hash))) denied();
    const next = await hash(newPassword);
    await this.profiles.mutateRegistry((r) => {
      const record = requireAccount(r, actorId);
      if (record.hash !== actor.hash) denied();
      record.hash = next;
      r.resets = r.resets.filter((g) => g.profileId !== actorId);
    });
  }
  issueReset(actorId: string, targetId: string): Promise<string> {
    return this.profiles.mutateRegistry((r) => {
      if (!requireAccount(r, actorId).isOwner) denied();
      requireAccount(r, targetId);
      r.resets = r.resets.filter((g) => g.profileId !== targetId && g.expires > Date.now());
      const token = this.newToken(32);
      r.resets.push({
        profileId: targetId,
        digest: digest(token),
        expires: Date.now() + 15 * 60_000,
      });
      return token;
    });
  }
  async resetPassword(token: string, password: string): Promise<string> {
    const next = await hash(password);
    return this.profiles.mutateRegistry((r) => {
      const ticket = grant(r, 'resets', token);
      requireAccount(r, ticket.profileId).hash = next;
      r.resets = r.resets.filter((g) => g.profileId !== ticket.profileId);
      return ticket.profileId;
    });
  }
}
