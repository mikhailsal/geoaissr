import { expect, test } from 'bun:test';
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { AccountStore } from '../accounts/store.ts';
import { acquireDataDirLock } from '../proc/lock.ts';
import { ProfileStore } from './profiles.ts';
import { claimed, command, disposable, pathsAt, read, snapshot } from './recovery-fixture.ts';

function refused(fn: () => unknown, blocker: string, code?: string): void {
  try {
    fn();
    throw new Error('Expected storage refusal');
  } catch (error) {
    expect(error).toMatchObject({ blocker, ...(code ? { code } : {}) });
  }
}
function refusedCode(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error('Expected storage refusal');
  } catch (error) {
    expect(error).toMatchObject({ code });
  }
}
function output(root: string): string {
  return join(root, 'output');
}

// Value: protects=adoption of existing claimed accounts; fails_when=init converts or discards registry data; no_claim=live migration admission.
test('init snapshots a legacy installation before writing paired metadata', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    await claimed(source);
    const paths = pathsAt(source);
    const before = readFileSync(paths.profilesFile, 'utf8');
    command(source, 'init');
    expect(readFileSync(paths.profilesFile, 'utf8')).toBe(before);
    expect(read(paths.stateFile)).toMatchObject({
      version: 1,
      mode: 'live',
      profileExpected: true,
    });
    expect(read(paths.pairFile)).toMatchObject({ version: 1 });
    const catalog = readdirSync(paths.backupRoot);
    expect(
      catalog.some((id) => {
        const manifest = read(join(paths.backupRoot, id, 'manifest.json'));
        return (
          typeof manifest === 'object' &&
          manifest !== null &&
          'kind' in manifest &&
          manifest.kind === 'pre-adoption'
        );
      }),
    ).toBe(true);
  });
});

// Value: protects=clone isolation and retired personal codes; fails_when=clone mutates the source or loses claims; no_claim=live rollback.
test('clone preserves a claim on isolated rehearsal roots', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const fixture = await claimed(source);
    command(source, 'init');
    const before = readFileSync(pathsAt(source).profilesFile, 'utf8');
    const result = command(source, 'clone', snapshot(source), '--out', output(root));
    expect(result.roots).toEqual({
      config: pathsAt(output(root)).configDir,
      data: pathsAt(output(root)).dataDir,
    });
    const clone = pathsAt(output(root));
    expect(read(clone.stateFile)).toMatchObject({ mode: 'rehearsal' });
    const profiles = new ProfileStore(clone.profilesFile);
    const accounts = new AccountStore(profiles, '');
    expect((await accounts.login('claimed', 'claimed-password')).profileId).toBe(
      fixture.host.profileId,
    );
    expect(profiles.getByToken(fixture.legacy.profileToken)).toBeUndefined();
    await accounts.setHost(fixture.owner.profileId, fixture.host.profileId, false);
    expect(readFileSync(pathsAt(source).profilesFile, 'utf8')).toBe(before);
  });
});

// Value: protects=lossless recovery of current account state; fails_when=restore changes credentials or privileges; no_claim=browser behavior.
test('latest restore can be activated while the source is selected', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const fixture = await claimed(source);
    await fixture.accounts.setHost(fixture.owner.profileId, fixture.host.profileId, false);
    command(source, 'init');
    const id = snapshot(source);
    const staged = command(source, 'restore', id, '--out', output(root));
    expect(staged.blockers ?? []).toEqual([]);
    command(source, 'activate', '--out', output(root));
    const profiles = new ProfileStore(pathsAt(output(root)).profilesFile);
    const accounts = new AccountStore(profiles, '');
    expect(await accounts.login('claimed', 'claimed-password')).toMatchObject({
      profileId: fixture.host.profileId,
      canHost: false,
    });
    expect(profiles.getByToken(fixture.legacy.profileToken)).toBeUndefined();
  });
});

// Value: protects=revoked hosting access; fails_when=stale restoration is admitted as lossless; no_claim=automatic reconciliation.
test('stale restore remains rehearsal and cannot activate', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const fixture = await claimed(source);
    command(source, 'init');
    const id = snapshot(source);
    await fixture.accounts.setHost(fixture.owner.profileId, fixture.host.profileId, false);
    const staged = command(source, 'restore', id, '--out', output(root));
    expect(staged.blockers).toContain('lossy');
    expect(read(pathsAt(output(root)).stateFile)).toMatchObject({ mode: 'rehearsal' });
    refused(() => command(source, 'activate', '--out', output(root)), 'lossy');
    expect(
      new AccountStore(new ProfileStore(pathsAt(source).profilesFile), '').get(
        fixture.host.profileId,
      )?.canHost,
    ).toBe(false);
  });
});

// Value: protects=changes made after staging; fails_when=activation ignores a changed source; no_claim=concurrent online writes.
test('activation refuses when source changes after staging', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const fixture = await claimed(source);
    command(source, 'init');
    command(source, 'restore', snapshot(source), '--out', output(root));
    await fixture.accounts.setHost(fixture.owner.profileId, fixture.host.profileId, false);
    refused(() => command(source, 'activate', '--out', output(root)), 'lossy');
  });
});

// Value: protects=expected registry against disappearance; fails_when=missing profiles are treated as an empty installation; no_claim=repair of damaged records.
test('missing expected registry blocks backup', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    await claimed(source);
    command(source, 'init');
    unlinkSync(pathsAt(source).profilesFile);
    refused(() => command(source, 'backup'), 'missing', 'GEO_STORAGE_RECOVERY_REQUIRED');
  });
});

// Value: protects=installation identity; fails_when=init silently replaces existing metadata; no_claim=manual recovery.
test('init refuses existing metadata rather than resetting it', async () => {
  await disposable((root) => {
    const source = join(root, 'source');
    command(source, 'init');
    const paths = pathsAt(source);
    const before = readFileSync(paths.stateFile, 'utf8');
    expect(() => command(source, 'init')).toThrow();
    expect(readFileSync(paths.stateFile, 'utf8')).toBe(before);
  });
});

// Value: protects=paired identity after interrupted metadata loss; fails_when=init overwrites a surviving sidecar; no_claim=manual metadata repair.
test('partial metadata cannot be silently reinitialized', async () => {
  await disposable((root) => {
    const source = join(root, 'source');
    command(source, 'init');
    const paths = pathsAt(source);
    const before = readFileSync(paths.stateFile, 'utf8');
    unlinkSync(paths.pairFile);
    expect(() => command(source, 'init')).toThrow();
    expect(readFileSync(paths.stateFile, 'utf8')).toBe(before);
    expect(existsSync(paths.pairFile)).toBe(false);
  });
});

// Value: protects=single active live generation; fails_when=retired roots can still run offline writers; no_claim=old unguarded builds.
test('retired source cannot create another backup after activation', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    await claimed(source);
    command(source, 'init');
    command(source, 'restore', snapshot(source), '--out', output(root));
    command(source, 'activate', '--out', output(root));
    refused(() => command(source, 'backup'), 'retired_generation');
  });
});

// Value: protects=offline coordination; fails_when=backup runs while the data lock is held; no_claim=barrier scheduling.
test('offline backup refuses a held data lock', async () => {
  await disposable((root) => {
    const source = join(root, 'source');
    command(source, 'init');
    const lock = acquireDataDirLock(pathsAt(source).lockFile);
    try {
      refusedCode(() => command(source, 'backup'), 'GEO_ALREADY_RUNNING');
    } finally {
      lock.release();
    }
  });
});

// Value: protects=private recovery data; fails_when=snapshot files are public or command results disclose secrets; no_claim=encrypted backups.
test('backup is private and results omit account secrets', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    const fixture = await claimed(source);
    command(source, 'init');
    const result = command(source, 'backup');
    if (!result.snapshotId) throw new Error('Missing snapshot ID');
    const dir = join(pathsAt(source).backupRoot, result.snapshotId);
    expect(statSync(dir).mode & 0o077).toBe(0);
    expect(statSync(join(dir, 'data', 'profiles.json')).mode & 0o077).toBe(0);
    const diagnostic = JSON.stringify(result);
    expect(diagnostic).not.toContain(fixture.legacy.profileToken);
    expect(diagnostic).not.toContain('claimed-password');
    expect(diagnostic).not.toContain(fixture.profiles.accountRecords()[0]?.hash ?? 'missing-hash');
  });
});

// Value: protects=source and backup isolation; fails_when=a symlink alias bypasses overlap checks; no_claim=hostile concurrent filesystem changes.
test('clone refuses an output alias inside the source', async () => {
  await disposable((root) => {
    const source = join(root, 'source');
    command(source, 'init');
    const alias = join(root, 'alias');
    symlinkSync(pathsAt(source).dataDir, alias, 'dir');
    refused(
      () => command(source, 'clone', snapshot(source), '--out', join(alias, 'copy')),
      'path_overlap',
    );
    expect(existsSync(join(pathsAt(source).dataDir, 'copy'))).toBe(false);
  });
});

// Value: protects=verified recovery points; fails_when=corrupted payloads are restored; no_claim=off-host backup integrity.
test('restore rejects a modified snapshot', async () => {
  await disposable(async (root) => {
    const source = join(root, 'source');
    await claimed(source);
    command(source, 'init');
    const id = snapshot(source);
    writeFileSync(join(pathsAt(source).backupRoot, id, 'data', 'profiles.json'), '{}');
    refusedCode(() => command(source, 'restore', id, '--out', output(root)), 'GEO_BACKUP_INVALID');
    expect(existsSync(output(root))).toBe(false);
  });
});
