import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { exercise } from './exercise.ts';
import { openStorage } from './online.ts';
import { candidate, child, contents, play, stable } from './admission-fixture.ts';
import { disposable, pathsAt } from './recovery-fixture.ts';

function success(result: ReturnType<typeof child>): void {
  expect(result).toMatchObject({ status: 0, output: { ok: true, code: 'OK' } });
}
function guard(root: string, backup: string) {
  const paths = pathsAt(root);
  paths.backupRoot = backup;
  return openStorage(paths, { fake: true, noTunnel: true, noOpen: true, port: 0, publicUrl: null });
}

// Value: protects=post-admission accounts, grants and every match through a fresh stable generation; fails_when=return loses player activity or retired roots start; no_claim=unguarded historical executables.
test('admitted candidate returns all live activity to a fresh stable generation', async () => {
  await disposable(async (root) => {
    const source = join(root, 'a');
    const next = join(root, 'b');
    const returned = join(root, 'c');
    const backup = join(root, 'backups');
    const build = candidate(root, 'reversible');
    const seeded = await exercise(pathsAt(source), 'seed', null);
    stable(source, backup, 'init');
    success(child(build, source, backup, 'prove', '--target', process.cwd()));
    stable(source, backup, 'migrate', '--target', build, '--out', next);
    stable(source, backup, 'activate', '--out', next);
    const played = play(build, next, backup, seeded);
    const old = contents(source);
    let refusal: unknown;
    try {
      guard(source, backup).release();
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toMatchObject({ blocker: 'retired_generation' });
    expect(contents(source)).toEqual(old);
    success(child(build, next, backup, 'migrate', '--target', process.cwd(), '--out', returned));
    success(child(build, next, backup, 'activate', '--out', returned));
    const lock = guard(returned, backup);
    try {
      expect(await exercise(pathsAt(returned), 'verify', played)).toEqual(played);
    } finally {
      lock.release();
    }
  });
});

// Value: protects=live roots against an unproven candidate despite a valid backup; fails_when=the candidate stages or starts without proof; no_claim=lossy adapter detection.
test('unproven candidate refuses live migration and leaves the source unchanged', async () => {
  await disposable(async (root) => {
    const source = join(root, 'a');
    const backup = join(root, 'backups');
    const build = candidate(root, 'reversible');
    const seeded = await exercise(pathsAt(source), 'seed', null);
    stable(source, backup, 'init');
    stable(source, backup, 'backup');
    const before = contents(source);
    expect(() => play(build, source, backup, seeded)).toThrow();
    const result = child(
      process.cwd(),
      source,
      backup,
      'migrate',
      '--target',
      build,
      '--out',
      join(root, 'b'),
    );
    expect(result).toMatchObject({ status: 2, output: { ok: false, blockers: ['unproven'] } });
    expect(contents(source)).toEqual(before);
    const copy = join(root, 'sandbox');
    const id = stable(source, backup, 'backup').snapshotId;
    if (!id) throw new Error('Missing snapshot');
    stable(source, backup, 'clone', id, '--out', copy);
    expect(play(build, copy, backup, seeded)).toBeDefined();
    expect(contents(source)).toEqual(before);
  });
});

// Value: protects=live admission from irreversible and lossy transformations; fails_when=proof certifies an unsafe return; no_claim=all possible migration defects.
test.each(['irreversible', 'lossy'] as const)(
  '%s migration cannot prove a live return',
  async (kind) => {
    await disposable(async (root) => {
      const source = join(root, 'a');
      const backup = join(root, 'backups');
      const build = candidate(root, kind);
      await exercise(pathsAt(source), 'seed', null);
      stable(source, backup, 'init');
      stable(source, backup, 'backup');
      const before = contents(source);
      const result = child(build, source, backup, 'prove', '--target', process.cwd());
      expect(result.status).toBe(2);
      expect(result.output).toMatchObject({ ok: false, blockers: [kind] });
      expect(contents(source)).toEqual(before);
    });
  },
);

// Value: protects=promotion and immutable history; fails_when=a same-number replacement can enter the live chain; no_claim=arbitrary branch merging.
test('a promoted release refuses a same-number candidate with a different migration digest', async () => {
  await disposable((root) => {
    const source = join(root, 'a'),
      promoted = join(root, 'new-main'),
      backup = join(root, 'catalog');
    const main = candidate(root, 'reversible');
    const other = candidate(root, 'lossy');
    stable(source, backup, 'init');
    expect(stable(source, backup, 'plan', '--target', main, '--dry-run').steps).toEqual([
      'synthetic',
    ]);
    stable(source, backup, 'migrate', '--target', main, '--out', promoted, '--promote-stable');
    stable(source, backup, 'activate', '--out', promoted);
    const before = contents(promoted);
    const result = child(other, promoted, backup, 'prove', '--target', main);
    expect(result).toMatchObject({ status: 2, output: { ok: false, blockers: ['divergent'] } });
    expect(contents(promoted)).toEqual(before);
  });
});
