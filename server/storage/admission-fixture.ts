import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { runStorage } from '../cli/storage.ts';
import { pathsAt } from './recovery-fixture.ts';

export type CandidateKind = 'reversible' | 'irreversible' | 'lossy';

export function copyBuild(dir: string): void {
  mkdirSync(dir);
  for (const name of ['server', 'shared', 'package.json', 'bun.lock'])
    cpSync(join(process.cwd(), name), join(dir, name), { recursive: true });
  symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'), 'dir');
}

/** A distinct build with an immutable, registered migration, not a mocked adapter. */
export function candidate(root: string, kind: CandidateKind): string {
  const dir = join(root, `candidate-${kind}`);
  copyBuild(dir);
  // Exercise the persistent target projector, even though the proposed values are identical.
  const reader = join(dir, 'server/storage/preflight.ts');
  writeFileSync(reader, readFileSync(reader, 'utf8') + '\n// Independent reader build.\n');
  const migration = `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { AppPaths } from '../../paths.ts';
function change(paths: AppPaths) {
  if (!existsSync(paths.profilesFile)) return;
  const value = JSON.parse(readFileSync(paths.profilesFile, 'utf8'));
  ${kind === 'lossy' ? 'if (value.profiles?.length) value.profiles.pop();' : ''}
  writeFileSync(paths.profilesFile, JSON.stringify(value, null, 2));
}
export const migration = { id: 'synthetic', from: 1, to: 2, up: change, down: ${kind === 'irreversible' ? 'null' : 'change'} };
`;
  const migrations = join(dir, 'server/storage/migrations');
  writeFileSync(join(migrations, 'synthetic.ts'), migration);
  const registry = join(migrations, 'registry.ts');
  const source = readFileSync(registry, 'utf8');
  const original = 'export const migrations: ReturnType<typeof register>[] = [];';
  if (!source.includes(original)) throw new Error('Migration registry fixture needs updating');
  writeFileSync(
    registry,
    `import { migration } from './synthetic.ts';\n` +
      source.replace(
        original,
        "export const migrations: ReturnType<typeof register>[] = [register(migration, new URL('./synthetic.ts', import.meta.url).href)];",
      ),
  );
  writeFileSync(
    join(dir, 'server/storage/admission-runner.ts'),
    `
import { resolveAppPaths } from '../paths.ts';
import { openStorage, withOfflineWriter } from './online.ts';
import { saveHarnessVerifiedEntry } from './harness-verified.ts';
import { exercise } from './exercise.ts';
const paths = resolveAppPaths();
paths.backupRoot = process.env.TEST_BACKUP_ROOT!;
withOfflineWriter(paths, (pair) => saveHarnessVerifiedEntry(pair.harnessVerifiedFile, 'codex', {
  cliVersion: 'fixture', verifiedAt: new Date().toISOString(), deliveryMode: 'mcp',
}), process.env.TEST_STABLE_BUILD);
const lock = openStorage(paths, { noTunnel: true, stableBuild: process.env.TEST_STABLE_BUILD } as never);
try {
  const payload = JSON.parse(await Bun.stdin.text());
  console.log(JSON.stringify(await exercise(paths, 'play', payload)));
} finally { lock.release(); }
`,
  );
  return dir;
}

export function stable(root: string, backup: string, ...args: string[]) {
  return runStorage([...args, '--backup-root', backup], pathsAt(root));
}

export function child(dir: string, root: string, backup: string, ...args: string[]) {
  const result = spawnSync(
    process.execPath,
    ['run', 'server/cli/storage.ts', ...args, '--backup-root', backup, '--json'],
    {
      cwd: dir,
      env: {
        ...process.env,
        GEOAISSR_CONFIG_DIR: join(root, 'config'),
        GEOAISSR_DATA_DIR: join(root, 'data'),
      },
      encoding: 'utf8',
    },
  );
  if (result.error) throw result.error;
  const output: unknown = JSON.parse(result.stdout);
  return { status: result.status, output };
}

export function play(dir: string, root: string, backup: string, seeded: unknown): unknown {
  const result = spawnSync(process.execPath, ['run', 'server/storage/admission-runner.ts'], {
    cwd: dir,
    env: {
      ...process.env,
      GEOAISSR_CONFIG_DIR: join(root, 'config'),
      GEOAISSR_DATA_DIR: join(root, 'data'),
      TEST_BACKUP_ROOT: backup,
      TEST_STABLE_BUILD: process.cwd(),
    },
    encoding: 'utf8',
    input: JSON.stringify(seeded),
  });
  if (result.status !== 0) throw new Error('Candidate runner failed');
  return JSON.parse(result.stdout) as unknown;
}

/** Compare every persistent byte, excluding transient lock bookkeeping. */
export function contents(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  function visit(dir: string, prefix: string): void {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'run' || entry.name === '.storage.lock') continue;
      const name = join(prefix, entry.name);
      const file = join(dir, entry.name);
      if (entry.isDirectory()) visit(file, name);
      else if (entry.isFile()) files[name] = readFileSync(file, 'base64');
    }
  }
  visit(root, '');
  return files;
}
