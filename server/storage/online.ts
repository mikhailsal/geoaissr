import { liveProjection, protectedIds } from './receipts.ts';
import type { AppPaths } from '../paths.ts';
import type { StartCliOptions } from '../cli/preflight.ts';
import { Barrier } from './barrier.ts';
import { buildId, fail, writeJson, type State } from './identity.ts';
import { admit } from './installation.ts';
import { lockInstallation, storagePaths } from './locks.ts';
import { list, prune, snapshot } from './snapshots.ts';
import { installGuard, type Guard } from './write-contract.ts';

const warning =
  'Не удалось создать резервную копию. Остановите сервер и выполните bun run storage -- backup.';
function schedule(paths: AppPaths, state: State, build: string, barrier: Barrier) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  function arm(retry: boolean) {
    if (stopped) return;
    const day = 86400000;
    timer = setTimeout(
      () => {
        void capture();
      },
      retry ? 3600000 : day - (Date.now() % day),
    );
    timer.unref();
  }
  async function capture() {
    try {
      await barrier.withSnapshot((deadline) => {
        if (!stopped) snapshot(paths, state, build, 'scheduled', deadline);
      });
      if (!stopped) prune(paths, protectedIds(paths, state));
      arm(false);
    } catch {
      console.warn(warning);
      arm(true);
    }
  }
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (
      list(paths).some(
        (m) =>
          m.installationId === state.installationId &&
          m.kind === 'scheduled' &&
          m.createdAtUtc.startsWith(today),
      )
    )
      arm(false);
    else void capture();
  } catch {
    console.warn(warning);
    arm(true);
  }
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

function guardForInstallation(paths: AppPaths, state: State, build: string): Guard {
  const barrier = new Barrier();
  return {
    barrier,
    beforeProfile() {
      if (state.profileExpected) return;
      writeJson(paths.stateFile, { ...state, profileExpected: true });
      state.profileExpected = true;
    },
    async beforeEnrollment() {
      if (state.mode === 'rehearsal') return;
      try {
        await barrier.withSnapshot((deadline) =>
          snapshot(paths, state, build, 'pre-migration', deadline),
        );
      } catch (error) {
        console.warn(warning);
        throw error;
      }
    },
  };
}

export function openStorage(paths: AppPaths, cli: StartCliOptions, rehearsal = false) {
  const mode = rehearsal ? 'rehearsal' : 'live';
  const lock = lockInstallation(paths, mode);
  try {
    const build = buildId();
    const state = admit(paths, build, mode);
    if (state.mode === 'rehearsal' && (!cli.noTunnel || cli.publicUrl))
      fail('rehearsal_only', 'GEO_INVALID_ARGS');
    const projection = liveProjection(paths, state, build, cli.stableBuild);
    const guard = guardForInstallation(paths, state, build);
    guard.project = projection?.project;
    const uninstall = installGuard(paths, guard);
    const stop = state.mode === 'live' ? schedule(paths, state, build, guard.barrier) : undefined;
    return {
      lockFile: lock.lockFile,
      release() {
        stop?.();
        projection?.close();
        uninstall();
        lock.release();
      },
    };
  } catch (error) {
    lock.release();
    throw error;
  }
}

export function withOfflineWriter(
  input: AppPaths,
  fn: (paths: AppPaths) => void,
  stableDir?: string,
) {
  const paths = storagePaths(input);
  const lock = lockInstallation(paths);
  try {
    const build = buildId();
    const state = admit(paths, build, 'live');
    const projection = liveProjection(paths, state, build, stableDir);
    const uninstall = installGuard(paths, {
      ...guardForInstallation(paths, state, build),
      project: projection?.project,
    });
    try {
      fn(paths);
    } finally {
      projection?.close();
      uninstall();
    }
  } finally {
    lock.release();
  }
}
