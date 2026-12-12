import { afterEach, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const HOOK = path.join(import.meta.dir, '..', '.githooks', 'pre-push');
const GUARD = path.join(import.meta.dir, 'check-pushed-env.sh');
const ZERO = '0'.repeat(40);
const ORIGIN = 'https://example.invalid/geoaissr.git';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const res = Bun.spawnSync(['git', ...args], { cwd });
  if (res.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${res.stderr.toString()}`);
  return res.stdout.toString().trim();
}

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'pushed-env-'));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'remote', 'add', 'origin', ORIGIN);
  // Exercise the installed entry point with the real executable guard it invokes.
  mkdirSync(path.join(dir, '.githooks'), { recursive: true });
  mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  copyFileSync(HOOK, path.join(dir, '.githooks', 'pre-push'));
  copyFileSync(GUARD, path.join(dir, 'scripts', 'check-pushed-env.sh'));
  return dir;
}

function commit(dir: string, message: string, files: Record<string, string | null>): string {
  for (const [name, content] of Object.entries(files)) {
    if (content === null) git(dir, 'rm', '-q', '--cached', name);
    else {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), content);
      git(dir, 'add', '-f', name);
    }
  }
  git(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

function prePush(
  dir: string,
  localSha: string,
  remoteSha: string,
  pushUrl = ORIGIN,
): { code: number; err: string } {
  const res = Bun.spawnSync([path.join(dir, '.githooks', 'pre-push'), 'origin', pushUrl], {
    cwd: dir,
    stdin: Buffer.from(`refs/heads/main ${localSha} refs/heads/main ${remoteSha}\n`),
  });
  return { code: res.exitCode, err: res.stderr.toString() };
}

// Value: protects=a .env committed and later untracked never leaves the machine (the public
// history would keep the secret); fails_when=the guard checks only the current index or skips
// commits of a new branch; why_new=pre-commit was removed, pre-push is the last local stop;
// seam=the hook's stdin protocol; no_claim=a .env pushed some other way than git push.
test('a push is rejected when an outgoing commit contained .env, even if later untracked', () => {
  const dir = repo();
  commit(dir, 'base', { 'README.md': 'x', '.env.example': 'KEY=' });
  const withEnv = commit(dir, 'oops', { '.env': 'KEY=secret' });
  const head = commit(dir, 'untrack', { '.env': null });
  expect(git(dir, 'ls-files', '.env')).toBe('');

  const newBranch = prePush(dir, head, ZERO);
  expect(newBranch.code).toBe(1);
  expect(newBranch.err).toContain(`commit ${withEnv} contains: .env`);

  const update = prePush(dir, head, git(dir, 'rev-parse', 'HEAD~2'));
  expect(update.code).toBe(1);
});

test('a push without .env in its outgoing commits passes, .env.example included', () => {
  const dir = repo();
  const base = commit(dir, 'base', { 'README.md': 'x' });
  const head = commit(dir, 'example', { '.env.example': 'KEY=', 'nested.env.ts': 'x' });
  expect(prePush(dir, head, ZERO).code).toBe(0);
  expect(prePush(dir, head, base).code).toBe(0);
  // Deleting a remote branch sends a zero local sha: nothing to check.
  expect(prePush(dir, ZERO, head).code).toBe(0);
});

test('commits already on the remote are not checked again', () => {
  const dir = repo();
  commit(dir, 'base', { 'README.md': 'x' });
  commit(dir, 'old env', { 'config/.env.local': 'KEY=old' });
  const pushed = commit(dir, 'untrack', { 'config/.env.local': null });
  const head = commit(dir, 'next', { 'b.txt': 'y' });
  expect(prePush(dir, head, pushed).code).toBe(0);
});

test('a .env under a non-ASCII folder is found, and an unreadable range rejects the push', () => {
  const dir = repo();
  commit(dir, 'base', { 'README.md': 'x' });
  const withEnv = commit(dir, 'oops', { 'секреты/.env': 'KEY=secret' });
  const head = commit(dir, 'untrack', { 'секреты/.env': null });
  const found = prePush(dir, head, ZERO);
  expect(found.code).toBe(1);
  expect(found.err).toContain(`commit ${withEnv} contains: секреты/.env`);

  // The remote moved since the last fetch: its tip is not in the local object database.
  const unknown = prePush(dir, head, 'f'.repeat(40));
  expect(unknown.code).toBe(1);
  expect(unknown.err).toContain('cannot list the outgoing commits');
});

// Value: protects=outgoing history is checked for the destination; fails_when=unrelated
// tracking refs suppress the scan; why_new=tracks the real pre-push destination;
// seam=none; no_claim=references on a remote are refreshed by this hook.
test('a new branch excludes only history already known at the push destination', () => {
  const dir = repo();
  const withEnv = commit(dir, 'old env', { '.env': 'KEY=fixture' });
  const untracked = commit(dir, 'untrack', { '.env': null });
  git(dir, 'remote', 'add', 'other', 'https://example.invalid/other.git');
  git(dir, 'update-ref', 'refs/remotes/other/main', untracked);

  const otherRemote = prePush(dir, untracked, ZERO);
  expect(otherRemote.code).toBe(1);
  expect(otherRemote.err).toContain(`commit ${withEnv} contains: .env`);

  git(dir, 'update-ref', 'refs/remotes/origin/main', untracked);
  expect(prePush(dir, untracked, ZERO).code).toBe(0);

  const differentDestination = prePush(dir, untracked, ZERO, 'https://example.invalid/publish.git');
  expect(differentDestination.code).toBe(1);
});

// Value: protects=an uninspectable outgoing commit rejects the push;
// fails_when=tree read errors are treated as no matches; why_new=the pre-push
// scan is the local check; seam=none; no_claim=the hook repairs corrupt objects.
test('a push is rejected when an outgoing commit tree cannot be read', () => {
  const dir = repo();
  const head = commit(dir, 'base', { 'README.md': 'x' });
  const tree = git(dir, 'rev-parse', 'HEAD^{tree}');
  const object = path.join(dir, '.git', 'objects', tree.slice(0, 2), tree.slice(2));
  renameSync(object, path.join(dir, 'fixture-unavailable-tree'));

  const rejected = prePush(dir, head, ZERO);
  expect(rejected.code).toBe(1);
  expect(rejected.err).toContain(`cannot inspect files in commit ${head}`);
});
