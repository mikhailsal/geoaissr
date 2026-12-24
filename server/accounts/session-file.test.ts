import { expect, test } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { ProfileStore } from '../storage/profiles.ts';
import { claimed, command, disposable, pathsAt, snapshot } from '../storage/recovery-fixture.ts';
import { AccountStore } from './store.ts';
import { createSessions } from './session.ts';
import { installationSessions, sessionStorage } from './session-file.ts';

// Value: protects=live generation continuity and rollback invalidation;
// fails_when=a snapshot restores a revoked session or activation loses a valid one;
// why_new=real generation change; seam=disposable installation; no_claim=production recovery.
test('activation keeps live sessions and post-snapshot revocations outside the restored profiles', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const target = join(root, 'next');
    const { accounts, owner, host } = await claimed(source);
    command(source, 'init');
    const original = installationSessions(pathsAt(source));
    const sessions = createSessions(() => {}, { storage: sessionStorage(original, accounts) });
    const first = sessions.issue(owner.profileId);
    const second = sessions.issue(host.profileId);
    const id = snapshot(source);
    sessions.revoke(first);
    sessions.stop();
    const clone = join(root, 'clone');
    command(source, 'clone', id, '--out', clone);
    expect(installationSessions(pathsAt(clone)).file).not.toBe(original.file);
    command(source, 'restore', id, '--out', target);
    command(source, 'activate', '--out', target);
    const active = installationSessions(pathsAt(target));
    expect(active).toEqual(original);
    const restored = new AccountStore(new ProfileStore(pathsAt(target).profilesFile), '');
    const storage = sessionStorage(active, restored);
    const next = createSessions(() => {}, { storage });
    expect(next.lookup(first)).toBeUndefined();
    expect(next.lookup(second)).toBe(host.profileId);
    next.stop();
    unlinkSync(active.file);
    const upgrade = createSessions(() => {}, { storage });
    expect(upgrade.lookup(second)).toBeUndefined();
  });
});
