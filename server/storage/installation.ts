import { randomUUID } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { AppPaths } from '../paths.ts';
import {
  activeSchema,
  buildId,
  canonical,
  fail,
  pairSchema,
  readJson,
  recovery,
  stateSchema,
  writeJson,
  type State,
} from './identity.ts';
import { lockInstallation, present, roots, storagePaths } from './locks.ts';
import { requireHistory } from './migrations/registry.ts';
import { validateFiles } from './preflight.ts';
import { list, snapshot } from './snapshots.ts';

export function pointer(state: State) {
  if (!state.controlRoot) fail('lossy');
  return path.join(state.controlRoot, 'active.json');
}
export function publishPointer(state: State, build: string) {
  const { installationId, generation, roots } = state;
  writeJson(pointer(state), { installationId, generation, roots, build });
}
export function writePair(paths: AppPaths, state: State) {
  const { version, installationId, generation } = stateSchema.parse(state);
  writeJson(paths.pairFile, { version, installationId, generation });
  writeJson(paths.stateFile, state);
}
export function readPair(paths: AppPaths): State {
  if (present(paths.stateFile) !== present(paths.pairFile)) recovery('mixed_pair');
  const state = readJson(paths.stateFile, stateSchema);
  const pair = readJson(paths.pairFile, pairSchema);
  if (
    state.installationId !== pair.installationId ||
    state.generation !== pair.generation ||
    canonical(state.roots) !== canonical(roots(paths))
  )
    recovery('mixed_pair');
  return state;
}
export function activeBuild(state: State): string {
  if (state.mode === 'rehearsal') return state.stableBuild;
  const active = readJson(pointer(state), activeSchema);
  if (
    active.generation !== state.generation ||
    active.installationId !== state.installationId ||
    canonical(active.roots) !== canonical(state.roots)
  )
    fail('retired_generation');
  return active.build;
}

function containsFiles(dir: string, except: string[] = []) {
  return present(dir) && readdirSync(dir).some((name) => !except.includes(name));
}
function empty(paths: AppPaths) {
  return (
    !containsFiles(paths.configDir, ['.storage.lock']) &&
    !containsFiles(paths.dataDir, ['run']) &&
    !containsFiles(paths.runDir, ['server.lock'])
  );
}
function hasCatalog(paths: AppPaths) {
  return (
    containsFiles(paths.backupRoot) ||
    containsFiles(storagePaths(paths).backupRoot) ||
    containsFiles(paths.controlRoot, ['live.lock'])
  );
}
function adopt(
  paths: AppPaths,
  mode: State['mode'],
  build: string,
  explicit: boolean,
  snapshotRehearsal = false,
): State {
  if (present(paths.stateFile) || present(paths.pairFile) || hasCatalog(paths))
    recovery('mixed_pair');
  const fresh = empty(paths);
  validateFiles(paths, mode === 'rehearsal');
  if (!fresh && !explicit) recovery('missing');
  const state: State = {
    version: 1,
    installationId: randomUUID(),
    generation: randomUUID(),
    mode,
    stableBuild: build,
    profileExpected: present(paths.profilesFile),
    roots: roots(paths),
    applied: [],
    ...(mode === 'live' ? { controlRoot: paths.controlRoot } : {}),
  };
  if (mode === 'live') {
    if ((statSync(paths.controlRoot).mode & 0o077) !== 0) recovery('permissions');
  }
  if (!fresh && (mode === 'live' || snapshotRehearsal))
    snapshot(paths, state, build, 'pre-adoption');
  writePair(paths, state);
  if (mode === 'live') publishPointer(state, build);
  return state;
}

export function initInstallation(
  input: AppPaths,
  mode: State['mode'] = 'live',
  snapshotRehearsal = false,
): State {
  const paths = storagePaths(input, input.backupRoot);
  const lock = lockInstallation(paths, mode);
  try {
    return adopt(paths, mode, buildId(), true, snapshotRehearsal);
  } finally {
    lock.release();
  }
}

export function inspectInstallation(
  paths: AppPaths,
  state: State,
  scope: 'all' | 'startup' = 'all',
) {
  if (
    !present(paths.profilesFile) &&
    (state.profileExpected ||
      list(paths).some(
        (m) =>
          m.installationId === state.installationId &&
          m.files.some((f) => f.path === 'data/profiles.json'),
      ))
  )
    recovery('missing');
  return validateFiles(paths, state.mode === 'rehearsal', scope);
}

export function admit(paths: AppPaths, build: string, mode: State['mode']): State {
  if (!present(paths.stateFile) && !present(paths.pairFile))
    return adopt(paths, mode, build, false);
  const state = readPair(paths);
  const active = activeBuild(state);
  if (
    state.mode === 'live' &&
    (active !== build || (state.stableBuild === build) === Boolean(state.receiptId))
  )
    fail('unproven');
  if (mode === 'rehearsal' && state.mode !== 'rehearsal') fail('mixed_pair');
  if (state.mode === 'live') requireHistory(state.applied);
  inspectInstallation(paths, state, 'startup');
  return state;
}
