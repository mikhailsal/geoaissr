import { spawn } from 'node:child_process';
import { parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';

type Data = { dir: string; config: string; data: string; memory: SharedArrayBuffer };
const options = workerData as Data;
const control = new Int32Array(options.memory, 0, 4);
const bytes = new Uint8Array(options.memory, 16);
const port = parentPort;
if (!port) throw new Error('Missing adapter channel');

function abort(): void {
  Atomics.store(control, 0, -1);
  Atomics.notify(control, 0);
  child.kill('SIGKILL');
  port?.close();
}

const child = spawn(
  process.execPath,
  ['run', path.join(options.dir, 'server/cli/storage-adapter.ts')],
  {
    cwd: options.dir,
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      GEOAISSR_ADAPTER_ROOT: path.dirname(options.config),
      GEOAISSR_CONFIG_DIR: options.config,
      GEOAISSR_DATA_DIR: options.data,
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  },
);
Atomics.store(control, 1, child.pid ?? 0);
if (Atomics.load(control, 0) === -2) {
  child.kill('SIGKILL');
  port.close();
}
let pending = false;

child.on('error', abort);
child.on('exit', () => {
  Atomics.store(control, 1, 0);
  abort();
});
child.stdin.on('error', abort);
child.stdout.on('error', abort);
child.stdout.on('data', (chunk: Buffer) => {
  const end = chunk.indexOf(10);
  if (!pending || (end >= 0 && end !== chunk.length - 1)) {
    abort();
    return;
  }
  // Transfer the line in bounded pieces. Only a newline ends a reply, even
  // when the installation inventory spans many stdout reads.
  const size = end < 0 ? chunk.length : end;
  for (let start = 0; start <= size; start += bytes.length) {
    const length = Math.min(bytes.length, size - start);
    const final = end >= 0 && start + length === size;
    bytes.set(chunk.subarray(start, start + length));
    Atomics.store(control, 2, length);
    if (Atomics.compareExchange(control, 0, 0, final ? 1 : 2) !== 0) {
      abort();
      return;
    }
    Atomics.notify(control, 0);
    if (final) {
      pending = false;
      return;
    }
    Atomics.wait(control, 0, 2, 30_000);
    if (Atomics.load(control, 0) !== 0) {
      abort();
      return;
    }
    if (start + length === size) return;
  }
});
port.on('message', (message: unknown) => {
  if (typeof message !== 'string' || pending || Atomics.load(control, 0) !== 0) {
    abort();
    return;
  }
  pending = true;
  child.stdin.write(`${message}\n`);
});
