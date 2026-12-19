import { plan, migrate } from '../storage/transitions.ts';
import { protectedIds } from '../storage/receipts.ts';
import { ERROR_REGISTRY, GeoError } from '../errors.ts';
import { resolveAppPaths, type AppPaths } from '../paths.ts';
import { buildId, fail, StorageError, type Roots } from '../storage/identity.ts';
import {
  activeBuild,
  initInstallation,
  inspectInstallation,
  readPair,
} from '../storage/installation.ts';
import { lockInstallation, storagePaths } from '../storage/locks.ts';
import { requireHistory } from '../storage/migrations/registry.ts';
import { list, remove, snapshot, verify } from '../storage/snapshots.ts';
import { activate, recover } from '../storage/staging.ts';

export interface Result {
  snapshotId?: string;
  snapshots?: { id: string; kind: string; createdAtUtc: string }[];
  roots?: Roots;
  steps?: string[];
  warnings?: string[];
  blockers?: string[];
  counts?: Record<string, number>;
}
const options: Record<string, string[]> = {
  plan: ['--target'],
  prove: ['--target'],
  migrate: ['--target', '--out'],
  init: [],
  backup: [],
  list: [],
  verify: [],
  remove: ['--confirm'],
  clone: ['--out'],
  restore: ['--out'],
  activate: ['--out'],
};
function usage(): never {
  return fail('usage', 'GEO_INVALID_ARGS');
}
function parse(argv: string[]) {
  const args = argv.filter((a) => a !== '--');
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const token = args[i] ?? '';
    if (!token.startsWith('-')) {
      positional.push(token);
      continue;
    }
    if (flags.has(token)) usage();
    const value = ['--json', '--dry-run', '--promote-stable', '--rehearsal'].includes(token)
      ? 'true'
      : args[++i];
    if (!value || value.startsWith('-')) usage();
    flags.set(token, value);
  }
  const [command = '', id = ''] = positional;
  if (!Object.hasOwn(options, command)) usage();
  const required = options[command] ?? [];
  const needsId = ['verify', 'remove', 'clone', 'restore'].includes(command);
  if (positional.length !== (needsId ? 2 : 1) || required.some((k) => !flags.has(k))) usage();
  const optional =
    command === 'init'
      ? ['--rehearsal']
      : command === 'plan'
        ? ['--dry-run']
        : command === 'migrate'
          ? ['--promote-stable']
          : [];
  for (const k of flags.keys())
    if (![...required, ...optional, '--json', '--backup-root'].includes(k)) usage();
  if (command === 'remove' && id !== flags.get('--confirm')) usage();
  return { command, id, flags, out: flags.get('--out') ?? '' };
}

export function runStorage(argv: string[], input = resolveAppPaths()): Result {
  const args = parse(argv);
  const paths = storagePaths(input, args.flags.get('--backup-root') ?? input.backupRoot);
  if (args.command === 'init')
    return {
      roots: initInstallation(paths, args.flags.has('--rehearsal') ? 'rehearsal' : 'live', true)
        .roots,
    };
  const lock = lockInstallation(paths);
  try {
    return execute(paths, args);
  } finally {
    lock.release();
  }
}

function execute(paths: AppPaths, { command, id, out, flags }: ReturnType<typeof parse>): Result {
  const state = readPair(paths);
  const active = activeBuild(state);
  const build = buildId();
  if (command === 'list') {
    const snapshots = list(paths)
      .filter((m) => m.installationId === state.installationId)
      .map(({ id, kind, createdAtUtc }) => ({ id, kind, createdAtUtc }));
    return { snapshots, counts: { snapshots: snapshots.length } };
  }
  if (command === 'clone' || command === 'restore')
    return recover(paths, state, out, id, command === 'restore', build);
  if (command === 'verify' || command === 'remove') {
    if (verify(paths, id).installationId !== state.installationId)
      fail('mixed_pair', 'GEO_BACKUP_INVALID');
    if (command === 'remove') remove(paths, id, protectedIds(paths, state));
    return { snapshotId: id };
  }
  const target = flags.get('--target') ?? '';
  if (command === 'plan' || command === 'prove')
    return plan(paths, state, target, flags.has('--dry-run'), command === 'prove');
  if (command === 'migrate')
    return migrate(paths, state, target, out, flags.has('--promote-stable'));
  if (state.mode === 'live' && active !== build) fail('unproven');
  requireHistory(state.applied);
  inspectInstallation(paths, state);
  if (command === 'activate') return activate(paths, state, out);
  if (command === 'backup') return { snapshotId: snapshot(paths, state, build, 'manual').id };
  return usage();
}

function main(argv: string[]) {
  try {
    const result = runStorage(argv);
    console.log(JSON.stringify({ ok: true, code: 'OK', ...result }));
  } catch (error) {
    const code = error instanceof GeoError ? error.code : 'GEO_CRASH';
    const details =
      error instanceof StorageError ? { blockers: [error.blocker], counts: error.counts } : {};
    const message = JSON.stringify({ ok: false, code, ...details });
    if (argv.includes('--json')) console.log(message);
    else console.error(message, ERROR_REGISTRY[code].fixTemplate);
    process.exitCode = ERROR_REGISTRY[code].exitCode;
  }
}
if (import.meta.main) main(Bun.argv.slice(2));
