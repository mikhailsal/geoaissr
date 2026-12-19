import { Worker } from 'node:worker_threads';
import type { AppPaths } from '../paths.ts';
import { fail } from './identity.ts';

const CHUNK_BYTES = 256 * 1024;

/** Private, persistent transport to an adapter running only on disposable roots. */
export class AdapterClient {
  private readonly memory = new SharedArrayBuffer(CHUNK_BYTES + 16);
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

  get available(): boolean {
    return !this.closed && Atomics.load(this.control, 0) === 0;
  }

  private receive(timeout: number): unknown {
    const deadline = performance.now() + timeout;
    const chunks: Buffer[] = [];
    for (;;) {
      const remaining = deadline - performance.now();
      if (remaining <= 0 || Atomics.wait(this.control, 0, 0, remaining) === 'timed-out')
        throw new Error();
      const state = Atomics.load(this.control, 0);
      if (state !== 1 && state !== 2) throw new Error();
      const length = Atomics.load(this.control, 2);
      chunks.push(Buffer.from(new Uint8Array(this.memory, 16, length)));
      if (Atomics.compareExchange(this.control, 0, state, 0) !== state) throw new Error();
      if (state === 1) break;
      Atomics.notify(this.control, 0);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return JSON.parse(text) as unknown;
  }

  request(op: string, payload?: unknown, store?: string, timeout = 30_000): unknown {
    const blocker = op === 'project' || timeout <= 2_000 ? 'write_rejected' : 'unproven';
    if (!this.available || !Number.isFinite(timeout) || timeout <= 0) {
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
      const reply = this.receive(Math.min(timeout, 30_000));
      if (!reply || typeof reply !== 'object' || Array.isArray(reply)) throw new Error();
      const obj = reply as Record<string, unknown>;
      if (
        Object.keys(obj).some((key) => !['ok', 'value', 'code'].includes(key)) ||
        typeof obj.ok !== 'boolean' ||
        (obj.code !== undefined && typeof obj.code !== 'string')
      )
        throw new Error();
      if (obj.ok && Object.hasOwn(obj, 'value') && obj.code === undefined) return obj.value;
      // Only an explicit, well-framed refusal leaves the adapter reusable.
      if (op !== 'project' || obj.ok || obj.code !== 'write_rejected' || 'value' in obj)
        throw new Error();
    } catch {
      this.close();
    }
    return fail(blocker);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    Atomics.store(this.control, 0, -2);
    Atomics.notify(this.control, 0);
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
