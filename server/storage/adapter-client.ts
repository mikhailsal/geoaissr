import { Worker } from 'node:worker_threads';
import type { AppPaths } from '../paths.ts';
import { fail } from './identity.ts';

const MAX_REPLY = 16 * 1024 * 1024;

/** Private, persistent transport to an adapter running only on disposable roots. */
export class AdapterClient {
  private readonly memory = new SharedArrayBuffer(MAX_REPLY + 16);
  private readonly control = new Int32Array(this.memory, 0, 4);
  private readonly worker: Worker;
  private closed = false;

  constructor(dir: string, paths: AppPaths) {
    try {
      this.worker = new Worker(new URL('./adapter-client-worker.ts', import.meta.url), {
        workerData: { dir, config: paths.configDir, data: paths.dataDir, memory: this.memory },
      });
      this.worker.on('error', () => {});
    } catch {
      fail('unproven');
    }
  }

  request(op: string, payload?: unknown, store?: string, timeout = 30_000): unknown {
    const blocker = op === 'project' || timeout <= 2_000 ? 'write_rejected' : 'unproven';
    if (
      this.closed ||
      Atomics.load(this.control, 0) !== 0 ||
      !Number.isFinite(timeout) ||
      timeout <= 0
    ) {
      this.close();
      return fail(blocker);
    }
    try {
      const request = JSON.stringify({
        v: 1,
        op,
        ...(store === undefined ? {} : { store }),
        ...(payload === undefined ? {} : { payload }),
      });
      this.worker.postMessage(request);
      const result = Atomics.wait(this.control, 0, 0, Math.min(timeout, 30_000));
      if (result === 'timed-out' || Atomics.load(this.control, 0) !== 1) throw new Error();
      const length = Atomics.load(this.control, 2);
      const reply: unknown = JSON.parse(Buffer.from(this.memory, 16, length).toString('utf8'));
      if (!reply || typeof reply !== 'object' || Array.isArray(reply)) throw new Error();
      const obj = reply as Record<string, unknown>;
      if (
        Object.keys(obj).some((key) => !['ok', 'value', 'code'].includes(key)) ||
        typeof obj.ok !== 'boolean' ||
        (obj.code !== undefined && typeof obj.code !== 'string') ||
        !obj.ok
      )
        throw new Error();
      if (Atomics.compareExchange(this.control, 0, 1, 0) !== 1) throw new Error();
      return obj.value;
    } catch {
      this.close();
      return fail(blocker);
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    Atomics.store(this.control, 0, -2);
    const pid = Atomics.load(this.control, 1);
    if (pid > 0) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* Already exited. */
      }
    }
    // If startup is still in progress, the worker observes the closed marker and
    // kills its child itself. Terminating it earlier could orphan that child.
    if (pid > 0) void this.worker.terminate();
  }
}
