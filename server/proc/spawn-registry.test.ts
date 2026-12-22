import { expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isProcessAlive } from './lock.ts';
import { readChildrenRegistry, registerChildRecord } from './registry.ts';
import { spawnManaged, stopAllManagedProcesses } from './spawn.ts';

// Registration is synchronous. Wait for the shell to publish its descendant's PID atomically.
function readReadyPid(dir: string): number {
  const ready = path.join(dir, 'ready');
  const deadline = Date.now() + 3000;
  while (!existsSync(ready)) {
    if (Date.now() >= deadline) throw new Error('Child did not publish its descendant');
  }
  return Number(readFileSync(ready, 'utf8'));
}

async function expectGone(...pids: number[]): Promise<void> {
  const deadline = Date.now() + 3000;
  while (pids.some(isProcessAlive) && Date.now() < deadline) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  for (const pid of pids) expect(isProcessAlive(pid)).toBe(false);
}

test('registration failure kills the group and suppresses late callbacks', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-register-'));
  const warning = spyOn(console, 'warn').mockImplementation(() => {});
  const childrenFile = path.join(dir, 'children.json');
  mkdirSync(childrenFile); // Atomic rename cannot replace a directory with a file.
  const chunks: string[] = [];
  const collect = (chunk: string): void => {
    chunks.push(chunk);
  };
  let leader = 0;
  let descendant = 0;
  let failure: unknown;
  const launch = () =>
    spawnManaged(
      {
        cmd: [
          'sh',
          '-c',
          'mkfifo hold; cat <hold & echo out; echo err >&2; echo $! >pid; mv pid ready; wait',
        ],
        cwd: dir,
        kind: 'registration-failure',
        childrenFile,
        stdinText: 'input',
        onStdoutChunk: collect,
        onStderrChunk: collect,
      },
      (file, entry) => {
        leader = entry.pid;
        descendant = readReadyPid(dir);
        expect(isProcessAlive(descendant)).toBe(true);
        try {
          registerChildRecord(file, entry);
        } catch (err) {
          failure = err;
          throw err;
        }
      },
    );
  try {
    let reported: unknown;
    try {
      launch();
    } catch (err) {
      reported = err;
    }
    expect(failure).toBeInstanceOf(Error);
    expect(reported).toBe(failure);
    // Shutdown must not be what kills the failed launch.
    await expectGone(leader, descendant);
    await stopAllManagedProcesses(0);
    expect(chunks).toEqual([]);
    expect(warning).not.toHaveBeenCalled();
  } finally {
    if (leader > 0 && (isProcessAlive(leader) || isProcessAlive(descendant))) {
      try {
        process.kill(-leader, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    warning.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('removal failure warns once without losing exit status or trailing output', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-unregister-'));
  const childrenFile = path.join(dir, 'children.json');
  const warning = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const handle = spawnManaged({
      cmd: ['sh', '-c', 'printf tail; exit 23'],
      cwd: dir,
      kind: 'removal-failure',
      childrenFile,
    });
    expect(readChildrenRegistry(childrenFile).map((entry) => entry.pid)).toEqual([handle.pid]);
    rmSync(childrenFile);
    mkdirSync(childrenFile);
    expect(await handle.exited).toEqual({ code: 23, signal: null });
    await handle.drained;
    expect(handle.getStdout()).toBe('tail');
    await handle.stop(0);
    await stopAllManagedProcesses(0);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(String(warning.mock.calls[0]?.[0])).toContain(childrenFile);
    expect(warning.mock.calls[0]?.[1]).toBeInstanceOf(Error);
  } finally {
    warning.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shutdown and a concurrent stop finish even when unregister fails', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-shutdown-'));
  const childrenFile = path.join(dir, 'children.json');
  const warning = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const handle = spawnManaged({
      cmd: ['sh', '-c', 'mkfifo hold; cat <hold'],
      cwd: dir,
      kind: 'shutdown',
      childrenFile,
    });
    rmSync(childrenFile);
    mkdirSync(childrenFile);
    await Promise.all([stopAllManagedProcesses(0), handle.stop(0), handle.drained]);
    expect(isProcessAlive(handle.pid)).toBe(false);
    expect(warning).toHaveBeenCalledTimes(1);
  } finally {
    await stopAllManagedProcesses(0);
    warning.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});
