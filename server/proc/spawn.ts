import { spawn, type ChildProcess } from 'node:child_process';
import { getProcessStartTime } from './lock.ts';
import { killProcessGroup, registerChildRecord, unregisterChildRecord } from './registry.ts';

export interface SpawnManagedOptions {
  cmd: readonly string[];
  cwd: string;
  env?: Record<string, string>;
  stdinText?: string;
  kind: string;
  childrenFile?: string;
  onStdoutChunk?: (chunk: string) => void;
  onStderrChunk?: (chunk: string) => void;
}

export interface ManagedProcess {
  readonly pid: number;
  readonly command: string;
  readonly exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  readonly drained?: Promise<void>;
  getStdout: () => string;
  getStderr: () => string;
  stop: (graceMs?: number) => Promise<void>;
}

const activeHandles = new Set<ManagedProcess>();
let exitHooksInstalled = false;

export function installProcessExitHooks(): void {
  if (exitHooksInstalled) return;
  exitHooksInstalled = true;
  process.on('exit', () => {
    for (const handle of activeHandles) {
      if (handle.pid <= 0) continue;
      try {
        process.kill(-handle.pid, 'SIGKILL');
      } catch {
        // ignore if already gone
      }
    }
  });
}

export async function stopAllManagedProcesses(graceMs = 1500): Promise<void> {
  const handles = [...activeHandles];
  await Promise.all(handles.map((h) => h.stop(graceMs)));
}

/**
 * Reap leftovers (MCP bridges, shells) a leader started after it exits on its own. The group id
 * cannot be reused while any member is alive, so this cannot hit an unrelated process.
 */
function reapProcessGroup(pid: number): void {
  if (pid <= 0) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Group already empty.
  }
}

/** Long-lived children (cloudflared) must not grow these buffers without bound. */
const MAX_CAPTURED_OUTPUT = 256 * 1024;

function keepTail(text: string): string {
  return text.length > MAX_CAPTURED_OUTPUT ? text.slice(-MAX_CAPTURED_OUTPUT) : text;
}

function attachStreamReaders(
  child: ChildProcess,
  opts: LaunchState,
): { getStdout: () => string; getStderr: () => string } {
  let stdoutAcc = '';
  let stderrAcc = '';
  child.stdout?.setEncoding('utf8');
  child.stderr?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    stdoutAcc = keepTail(stdoutAcc + chunk);
    opts.onStdoutChunk?.(chunk);
  });
  child.stderr?.on('data', (chunk: string) => {
    stderrAcc = keepTail(stderrAcc + chunk);
    opts.onStderrChunk?.(chunk);
  });
  return {
    getStdout: () => stdoutAcc,
    getStderr: () => stderrAcc,
  };
}

// Reap on exit, then allow buffered output to drain without waiting indefinitely on inherited pipes.
function waitForDrain(child: ChildProcess, exited: ManagedProcess['exited']): Promise<void> {
  const closed = new Promise<void>((resolve) =>
    child.once('close', () => {
      resolve();
    }),
  );
  return exited.then(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      closed,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 1000);
      }),
    ]);
    if (timer) clearTimeout(timer);
  });
}

interface LaunchState extends Pick<SpawnManagedOptions, 'onStdoutChunk' | 'onStderrChunk'> {
  registeredFile?: string;
}

function trackChild(child: ChildProcess, command: string, state: LaunchState): ManagedProcess {
  const pid = child.pid ?? 0;
  const streams = attachStreamReaders(child, state);
  child.stdin?.on('error', () => {
    // Ignore EPIPE when the child exits before consuming stdin or fails to spawn.
  });
  const exited = new Promise<Awaited<ManagedProcess['exited']>>((resolve) => {
    child.once('exit', (code, signal) => {
      reapProcessGroup(pid);
      activeHandles.delete(handle);
      if (state.registeredFile) {
        try {
          unregisterChildRecord(state.registeredFile, pid);
        } catch (err) {
          console.warn(`Failed to unregister child ${pid} from ${state.registeredFile}`, err);
        }
      }
      resolve({ code, signal });
    });
    child.on('error', () => {
      // Spawn failures have no PID or exit event. A live child still owns its group.
      if (pid <= 0) resolve({ code: 1, signal: null });
    });
  });
  const drained = waitForDrain(child, exited);

  let stopping: Promise<void> | null = null;
  const handle: ManagedProcess = {
    pid,
    command,
    exited,
    drained,
    getStdout: streams.getStdout,
    getStderr: streams.getStderr,
    stop: async (graceMs = 2000) => {
      if (stopping) return stopping;
      stopping = (async () => {
        if (pid > 0) {
          await killProcessGroup(pid, graceMs);
        }
        await exited;
      })();
      return stopping;
    },
  };

  if (pid > 0) activeHandles.add(handle);
  return handle;
}

export function spawnManaged(
  opts: SpawnManagedOptions,
  register = registerChildRecord,
): ManagedProcess {
  installProcessExitHooks();
  const [command, ...args] = opts.cmd;
  if (!command) throw new Error('spawnManaged: empty cmd');

  const child = spawn(command, args, {
    cwd: opts.cwd,
    env: opts.env,
    detached: true,
    stdio: [opts.stdinText !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });

  const state: LaunchState = {};
  const handle = trackChild(child, command, state);
  const { pid } = handle;
  try {
    const file = opts.childrenFile;
    if (pid > 0 && file) {
      const startTime = getProcessStartTime(pid) ?? String(Date.now());
      register(file, { pid, startTime, command, kind: opts.kind });
      state.registeredFile = file;
    }
    if (opts.stdinText !== undefined) child.stdin?.end(opts.stdinText);
  } catch (err) {
    reapProcessGroup(pid);
    throw err;
  }

  // A failed launch has no caller-owned handle. Drain its pipes without invoking callbacks.
  state.onStdoutChunk = opts.onStdoutChunk;
  state.onStderrChunk = opts.onStderrChunk;
  return handle;
}
