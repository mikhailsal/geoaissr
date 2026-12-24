import { expect, test } from 'bun:test';
import { mkdirSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { StorageError, syncDir } from '../storage/identity.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { claimed, disposable, pathsAt } from '../storage/recovery-fixture.ts';
import { sessionStorage, SessionSyncError } from './session-file.ts';
import { createSessions } from './session.ts';
import { AccountStore } from './store.ts';

type Limits = { max?: number; perAccount?: number; now?: () => number; ttlMs?: number };

async function fixture(root: string, limits: Limits = {}, sync = syncDir) {
  const { accounts, owner, host } = await claimed(root);
  const location = { file: join(root, 'sessions.json'), installationId: 'fixture' };
  const closed: string[] = [];
  const storage = sessionStorage(location, accounts, sync);
  const sessions = createSessions((id) => closed.push(id), { storage, ...limits });
  const other = sessions.issue(host.profileId);
  const first = sessions.issue(owner.profileId);
  const second = sessions.issue(owner.profileId);
  function restart() {
    sessions.stop();
    const restored = new AccountStore(new ProfileStore(pathsAt(root).profilesFile), '');
    return createSessions(() => {}, { storage: sessionStorage(location, restored), ...limits });
  }
  function block() {
    renameSync(location.file, location.file + '.saved');
    mkdirSync(location.file);
    return () => {
      rmdirSync(location.file);
      renameSync(location.file + '.saved', location.file);
    };
  }
  return { accounts, owner, host, other, first, second, closed, sessions, storage, restart, block };
}

// Value: protects=retryable logout after real rename failure; fails_when=retry gets 401 or restart restores a revoked sibling;
// why_new=checks the failed and repaired states; seam=blocked destination; no_claim=power loss.
for (const all of [false, true]) {
  test(`failed ${all ? 'global' : 'single'} logout can retry with the same cookie`, async () => {
    await disposable(async (root) => {
      const { sessions, first, second, other, owner, host, closed, block, restart } =
        await fixture(root);
      const logout = () => {
        if (all) sessions.revokeAll(owner.profileId);
        else sessions.revoke(first);
      };
      const restore = block();
      expect(logout).toThrow(StorageError);
      expect(sessions.lookup(first)).toBeUndefined();
      expect(sessions.renew(first)).toBe(false);
      expect(sessions.lookup(second)).toBe(all ? undefined : owner.profileId);
      expect(sessions.lookup(other)).toBe(host.profileId);
      restore();
      expect(sessions.lookup(first)).toBe(owner.profileId);
      expect(sessions.lookup(second)).toBe(owner.profileId);
      expect(closed).toEqual([]);
      logout();
      expect(closed).toEqual(all ? [first, second] : [first]);
      expect(sessions.renew(first)).toBe(false);
      const next = restart();
      expect(next.lookup(first)).toBeUndefined();
      expect(next.lookup(second)).toBe(all ? undefined : owner.profileId);
      expect(next.lookup(other)).toBe(host.profileId);
      next.stop();
    });
  });
}

// Value: protects=coherence when a read-only volume rejects writes but still serves the old session file;
// fails_when=a failed logout closes sockets or loses the actor; seam=write rejection before rename; no_claim=filesystem permissions.
test('readable unchanged storage keeps a rejected logout retryable even across restart', async () => {
  await disposable(async (root) => {
    const { sessions, first, second, other, owner, host, storage, restart, closed } =
      await fixture(root);
    storage.save = () => {
      throw new StorageError('write_rejected', 'GEO_STORAGE_INCOMPATIBLE');
    };
    expect(() => {
      sessions.revokeAll(owner.profileId);
    }).toThrow(StorageError);
    expect(sessions.lookup(first)).toBe(owner.profileId);
    expect(sessions.lookup(second)).toBe(owner.profileId);
    expect(sessions.lookup(other)).toBe(host.profileId);
    expect(closed).toEqual([]);
    const next = restart();
    expect(next.lookup(first)).toBe(owner.profileId);
    expect(next.lookup(second)).toBe(owner.profileId);
    next.revokeAll(owner.profileId);
    next.stop();
    const final = restart();
    expect(final.lookup(first)).toBeUndefined();
    expect(final.lookup(second)).toBeUndefined();
    expect(final.lookup(other)).toBe(host.profileId);
    final.stop();
  });
});

// Value: protects=transactional eviction and replacement; fails_when=a rejected login evicts a current socket or persists it later;
// why_new=real failed rename followed by a successful unrelated write; seam=tiny caps; no_claim=capacity stress.
for (const kind of ['global', 'account', 'replacement']) {
  test(`failed issuance preserves the ${kind} candidate in memory and on disk`, async () => {
    await disposable(async (root) => {
      const limits = kind === 'global' ? { max: 3 } : { perAccount: 2 };
      const { sessions, owner, host, other, first, second, block, restart, closed } = await fixture(
        root,
        limits,
      );
      const restore = block();
      const replace = kind === 'replacement' ? other : undefined;
      expect(() => sessions.issue(owner.profileId, replace)).toThrow(StorageError);
      expect(sessions.lookup(other)).toBe(host.profileId);
      expect(sessions.lookup(first)).toBe(owner.profileId);
      expect(sessions.lookup(second)).toBe(owner.profileId);
      expect(closed).toEqual([]);
      restore();
      expect(sessions.renew(second)).toBe(true);
      const next = restart();
      expect(next.lookup(other)).toBe(host.profileId);
      expect(next.lookup(first)).toBe(owner.profileId);
      expect(next.lookup(second)).toBe(owner.profileId);
      const fresh = next.issue(owner.profileId, replace);
      expect(next.lookup(other)).toBe(kind === 'account' ? host.profileId : undefined);
      expect(next.lookup(first)).toBe(kind === 'global' ? owner.profileId : undefined);
      expect(next.lookup(second)).toBe(owner.profileId);
      expect(next.lookup(fresh)).toBe(owner.profileId);
      next.stop();
    });
  });
}

// Value: protects=visible post-rename revocations; fails_when=later activity writes a deleted digest back;
// why_new=the sync boundary is after publication; seam=injected directory sync error; no_claim=power loss.
test('an uncertain directory sync never restores a renamed-away session', async () => {
  await disposable(async (root) => {
    let reject = false;
    const sync = (dir: string) => {
      if (reject) throw new Error('Directory sync failed');
      syncDir(dir);
    };
    const { sessions, owner, host, first, second, other, restart, closed, storage } = await fixture(
      root,
      {},
      sync,
    );
    reject = true;
    expect(() => {
      sessions.revokeAll(owner.profileId);
    }).toThrow(SessionSyncError);
    expect(storage.load().size).toBe(1);
    expect(closed).toEqual([first, second]);
    expect(sessions.lookup(first)).toBeUndefined();
    expect(sessions.renew(second)).toBe(false);
    reject = false;
    expect(sessions.renew(other)).toBe(true);
    const next = restart();
    expect(next.lookup(first)).toBeUndefined();
    expect(next.lookup(second)).toBeUndefined();
    expect(next.lookup(other)).toBe(host.profileId);
    next.stop();
  });
});

// Value: protects=deadline and replacement boundaries after failed publication;
// fails_when=a failed renewal slides the deadline or a renamed-away token returns;
// why_new=restart before any further successful write; seam=directory sync error; no_claim=power loss.
test('failed sync retains only the previous grants that survived replacement', async () => {
  await disposable(async (root) => {
    let now = 1;
    const sync = (dir: string) => {
      if (now > 1) throw new Error('Directory sync failed');
      syncDir(dir);
    };
    const { sessions, owner, first, second, other, restart, closed, storage } = await fixture(
      root,
      { now: () => now, ttlMs: 1000 },
      sync,
    );
    now = 501;
    expect(() => sessions.issue(owner.profileId, other)).toThrow(SessionSyncError);
    expect(sessions.lookup(other)).toBeUndefined();
    expect(closed).toEqual([other]);
    expect(storage.load().size).toBe(2);
    expect(() => sessions.renew(first)).toThrow(SessionSyncError);
    const next = restart();
    expect(next.lookup(other)).toBeUndefined();
    expect(next.lookup(first)).toBe(owner.profileId);
    expect(next.lookup(second)).toBe(owner.profileId);
    now = 1001;
    expect(next.lookup(first)).toBeUndefined();
    expect(next.lookup(second)).toBeUndefined();
    next.stop();
  });
});

// Value: protects=credential commits remain authoritative through cleanup failure; fails_when=an old password seal survives in memory or on reload;
// why_new=real password rotation and failed cleanup; seam=blocked session file only; no_claim=HTTP response.
for (const reset of [false, true]) {
  test(`password ${reset ? 'reset' : 'change'} closes sockets despite failed cleanup`, async () => {
    await disposable(async (root) => {
      const { accounts, owner, host, sessions, first, second, other, block, restart, closed } =
        await fixture(root);
      const restore = block();
      if (reset) {
        const code = await accounts.issueReset(owner.profileId, owner.profileId);
        expect(await accounts.resetPassword(code, 'new-password')).toBe(owner.profileId);
      } else await accounts.changePassword(owner.profileId, 'owner-password', 'new-password');
      sessions.passwordChanged(owner.profileId);
      expect(closed).toEqual([first, second]);
      expect(sessions.lookup(first)).toBeUndefined();
      expect(sessions.renew(second)).toBe(false);
      expect(sessions.lookup(other)).toBe(host.profileId);
      restore();
      const next = restart();
      expect(next.lookup(first)).toBeUndefined();
      expect(next.lookup(second)).toBeUndefined();
      expect(next.lookup(other)).toBe(host.profileId);
      expect(next.lookup(next.issue(owner.profileId))).toBe(owner.profileId);
      next.stop();
    });
  });
}
