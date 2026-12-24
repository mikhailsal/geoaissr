import { asyncWrite, checkWrite, guardFor } from './write-contract.ts';
import {
  emptyRegistry,
  privateProfilesSchema,
  readableProfilesSchema,
  type Registry,
} from '../accounts/store-schema.ts';
import type { StatisticsUpdate } from '../../shared/statistics.ts';
import type { AudioPreferences } from '../../shared/audio-preferences.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, readFileSync } from 'node:fs';
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { starterAvatar } from '../../shared/avatar-starter.ts';
import { profilesFileSchema, type StoredProfile } from '../../shared/storage-schemas.ts';
import { validateWrite } from './preflight.ts';
import { normalizeProfileToken } from '../../shared/profile-token.ts';

export const PROFILE_STORE_ERROR = 'Profiles unavailable; inspect the private profile registry.';
const MAX_PENDING_WRITES_PER_PROFILE = 8;
const MAX_WRITES_PER_PROFILE_WINDOW = 8;
const PROFILE_WRITE_WINDOW_MS = 2_000;

function sameAudioPreferences(
  a: AudioPreferences | undefined,
  b: AudioPreferences | undefined,
): boolean {
  return (
    a?.effects === b?.effects &&
    a?.music === b?.music &&
    a?.effectsVolume === b?.effectsVolume &&
    a?.musicVolume === b?.musicVolume
  );
}

function sameAvatar(a: StoredProfile['avatar'], b: StoredProfile['avatar']): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Serialized durable mutations publish only after their atomic replacement succeeds. */
export class ProfileStore {
  private registry = emptyRegistry();
  private byId = new Map<string, StoredProfile>();
  private byToken = new Map<string, StoredProfile>();
  private available = true;
  private writeTail: Promise<void> = Promise.resolve();
  private pendingWrites = new Map<string | symbol, number>();
  private writeTimes = new Map<string, number[]>();
  private reservedIds = new Set<string>();
  private reservedTokens = new Set<string>();
  constructor(
    private readonly file: string,
    private readonly registerSecrets: (tokens: string[]) => void = () => {},
    private readonly report: (message: string) => void = () => {},
  ) {
    try {
      const document = readableProfilesSchema.parse(
        validateWrite('profiles', JSON.parse(readFileSync(file, 'utf8'))),
      );
      if (document.version === 2) this.registry = document.registry;
      this.registerSecrets(document.profiles.map((p) => p.profileToken));
      chmodSync(file, 0o600);
      this.publish(
        document.profiles.map((p) => ({ ...p, avatar: p.avatar ?? starterAvatar(p.profileId) })),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      this.available = false;
      this.report(PROFILE_STORE_ERROR);
    }
  }
  isAvailable(): boolean {
    return this.available;
  }
  /** Admit a profile write before queuing it. */
  admitWrite(profileId: string, now = Date.now()): boolean {
    const times = (this.writeTimes.get(profileId) ?? []).filter(
      (time) => time > now - PROFILE_WRITE_WINDOW_MS,
    );
    if (times.length >= MAX_WRITES_PER_PROFILE_WINDOW) {
      if (times.length > 0) this.writeTimes.set(profileId, times);
      return false;
    }
    times.push(now);
    this.writeTimes.set(profileId, times);
    return true;
  }
  writeRetryAfterMs(profileId: string, now = Date.now()): number {
    const first = (this.writeTimes.get(profileId) ?? []).find(
      (time) => time > now - PROFILE_WRITE_WINDOW_MS,
    );
    return first === undefined ? 1 : Math.max(1, first + PROFILE_WRITE_WINDOW_MS - now);
  }
  flush(): Promise<void> {
    return this.writeTail;
  }
  getById(id: string): StoredProfile | undefined {
    return this.available ? this.byId.get(id) : undefined;
  }
  getByToken(raw: string): StoredProfile | undefined {
    const code = normalizeProfileToken(raw);
    return this.available && code ? this.byToken.get(code) : undefined;
  }
  private publish(profiles: StoredProfile[]): void {
    this.byId = new Map(
      profiles.map((p) => {
        if (p.excludedMatchIds) Object.freeze(p.excludedMatchIds);
        if (p.audioPreferences) Object.freeze(p.audioPreferences);
        return [p.profileId, Object.freeze({ ...p })];
      }),
    );
    const claimed = new Set(this.registry.accounts.map((a) => a.profileId));
    this.byToken = new Map(
      [...this.byId.values()]
        .filter((p) => !claimed.has(p.profileId))
        .map((p) => [p.profileToken, p]),
    );
  }
  private async commit(profiles: StoredProfile[], registry = this.registry): Promise<void> {
    if (!this.available) throw new Error(PROFILE_STORE_ERROR);
    checkWrite(
      this.file,
      'profiles',
      registry.accounts.length ? { version: 2, profiles, registry } : { version: 1, profiles },
    );
    const document = registry.accounts.length
      ? privateProfilesSchema.parse({ version: 2, profiles, registry })
      : profilesFileSchema.parse({ version: 1, profiles });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    let replaced = false;
    try {
      await mkdir(path.dirname(this.file), { recursive: true });
      await writeFile(temporary, JSON.stringify(document, null, 2) + '\n', {
        mode: 0o600,
        flag: 'wx',
        flush: true,
      });
      await rename(temporary, this.file);
      replaced = true;
      const directory = await open(path.dirname(this.file), 'r');
      try {
        await directory.sync();
      } finally {
        await directory.close();
      }
    } catch {
      // After rename, the old snapshot must never be used to authorize another claim.
      if (replaced) this.available = false;
      try {
        await unlink(temporary);
      } catch {
        /* No temporary file was created. */
      }
      this.report(PROFILE_STORE_ERROR);
      throw new Error(PROFILE_STORE_ERROR);
    }
    if (document.version === 2) this.registry = document.registry;
    this.publish(document.profiles);
  }
  hasAccounts(): boolean {
    return this.registry.accounts.length !== 0;
  }
  registerPrivateToken(token: string): void {
    this.registerSecrets([token]);
  }
  accountRecords(): ReadonlyArray<Readonly<Registry['accounts'][number]>> {
    return this.available ? this.registry.accounts.map((a) => ({ ...a })) : [];
  }
  mutateRegistry<T>(operation: (registry: Registry, profiles: StoredProfile[]) => T): Promise<T> {
    return this.queueWrite(Symbol.for('account-registry'), async () => {
      const registry = structuredClone(this.registry);
      const profiles = [...this.byId.values()];
      const result = operation(registry, profiles);
      await this.commit(profiles, registry);
      return result;
    });
  }
  private queueWrite<T>(profileId: string | symbol, operation: () => Promise<T>): Promise<T> {
    if (!this.available) return Promise.reject(new Error(PROFILE_STORE_ERROR));
    const pending = this.pendingWrites.get(profileId) ?? 0;
    if (pending >= MAX_PENDING_WRITES_PER_PROFILE)
      return Promise.reject(new Error(PROFILE_STORE_ERROR));
    this.pendingWrites.set(profileId, pending + 1);
    const write = this.writeTail.then(async () => {
      // Take the exclusive snapshot outside the write batch to avoid waiting for ourselves.
      if (profileId === Symbol.for('account-registry') && !this.hasAccounts())
        await guardFor(this.file)?.beforeEnrollment();
      return asyncWrite(this.file, operation);
    });
    this.writeTail = write.then(
      () => undefined,
      () => undefined,
    );
    return write.finally(() => {
      const remaining = (this.pendingWrites.get(profileId) ?? 1) - 1;
      if (remaining > 0) this.pendingWrites.set(profileId, remaining);
      else this.pendingWrites.delete(profileId);
    });
  }
  create(
    input: Omit<StoredProfile, 'profileId' | 'profileToken'> & { profileId?: string },
    canCommit: () => boolean = () => true,
  ): Promise<StoredProfile> {
    const profileId = input.profileId ?? randomUUID();
    if (this.byId.has(profileId) || this.reservedIds.has(profileId))
      return Promise.reject(new Error('Profile already enrolled.'));
    let profileToken: string;
    do {
      profileToken = randomBytes(16).toString('hex');
    } while (this.byToken.has(profileToken) || this.reservedTokens.has(profileToken));
    this.reservedIds.add(profileId);
    this.reservedTokens.add(profileToken);
    this.registerSecrets([profileToken]);
    const profile = {
      ...input,
      profileId,
      profileToken,
      avatar: input.avatar ?? starterAvatar(profileId),
    };
    return this.queueWrite(profileId, async () => {
      if (this.byId.has(profileId)) throw new Error('Profile already enrolled.');
      if (!canCommit()) throw new Error(PROFILE_STORE_ERROR);
      await this.commit([...this.byId.values(), profile]);
      const saved = this.byId.get(profileId);
      if (!saved) throw new Error(PROFILE_STORE_ERROR);
      return saved;
    }).finally(() => {
      this.reservedIds.delete(profileId);
      this.reservedTokens.delete(profileToken);
    });
  }
  acceptDiagnostics(
    profileId: string,
    canCommit: () => boolean = () => true,
  ): Promise<StoredProfile> {
    return this.queueWrite(profileId, async () => {
      const current = this.getById(profileId);
      if (!current || !canCommit()) throw new Error(PROFILE_STORE_ERROR);
      if (current.diagnosticsAccepted) return current;
      await this.commit(
        [...this.byId.values()].map((p) =>
          p.profileId === profileId ? { ...p, diagnosticsAccepted: true } : p,
        ),
      );
      const saved = this.getById(profileId);
      if (!saved) throw new Error(PROFILE_STORE_ERROR);
      return saved;
    });
  }
  edit(
    profileId: string,
    nick: string,
    color: StoredProfile['color'],
    avatar?: StoredProfile['avatar'],
    admitted = false,
  ): Promise<StoredProfile> {
    if (!admitted && !this.admitWrite(profileId))
      return Promise.reject(new Error(PROFILE_STORE_ERROR));
    return this.queueWrite(profileId, async () => {
      const current = this.byId.get(profileId);
      if (!current) throw new Error(PROFILE_STORE_ERROR);
      const nextAvatar = avatar ?? current.avatar;
      if (
        current.nick === nick &&
        current.color === color &&
        sameAvatar(current.avatar, nextAvatar)
      )
        return current;
      await this.commit(
        [...this.byId.values()].map((p) =>
          p.profileId === profileId ? { ...p, nick, color, avatar: nextAvatar } : p,
        ),
      );
      const saved = this.byId.get(profileId);
      if (!saved) throw new Error(PROFILE_STORE_ERROR);
      return saved;
    });
  }
  editStatistics(
    profileId: string,
    update: StatisticsUpdate,
    authorized: () => boolean,
  ): Promise<boolean> {
    // Resolve both the credential and the current preferences *inside* the registry queue.
    return this.queueWrite(profileId, async () => {
      const current = this.byId.get(profileId);
      if (!current || !authorized()) return false;
      const next = { ...current };
      if ('filter' in update) {
        if ((current.statisticsFilter ?? 'completed') === update.filter) return true;
        next.statisticsFilter = update.filter;
      } else {
        const ids = new Set(current.excludedMatchIds);
        if (ids.has(update.matchId) === update.excluded) return true;
        if (update.excluded) ids.add(update.matchId);
        else ids.delete(update.matchId);
        next.excludedMatchIds = [...ids];
      }
      await this.commit([...this.byId.values()].map((p) => (p === current ? next : p)));
      return true;
    });
  }
  editAudioPreferences(
    profileId: string,
    preferences: AudioPreferences,
    admitted = false,
  ): Promise<StoredProfile> {
    if (!admitted && !this.admitWrite(profileId))
      return Promise.reject(new Error(PROFILE_STORE_ERROR));
    return this.queueWrite(profileId, async () => {
      const current = this.byId.get(profileId);
      if (!current) throw new Error(PROFILE_STORE_ERROR);
      if (sameAudioPreferences(current.audioPreferences, preferences)) return current;
      await this.commit(
        [...this.byId.values()].map((profile) =>
          profile.profileId === profileId ? { ...profile, audioPreferences: preferences } : profile,
        ),
      );
      const saved = this.byId.get(profileId);
      if (!saved) throw new Error(PROFILE_STORE_ERROR);
      return saved;
    });
  }
}
