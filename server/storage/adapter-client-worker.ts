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
let buffer = Buffer.alloc(0);
child.on('error', abort);
child.on('exit', () => {
  Atomics.store(control, 1, 0);
  abort();
});
child.stdin.on('error', abort);
child.stdout.on('error', abort);
child.stdout.on('data', (chunk: Buffer) => {
  if (!pending || buffer.length + chunk.length > bytes.length) {
    abort();
    return;
  }
  buffer = Buffer.concat([buffer, chunk]);
  const end = buffer.indexOf(10);
  if (end < 0) return;
  if (end !== buffer.length - 1) {
    abort();
    return;
  }
  bytes.set(buffer.subarray(0, end));
  Atomics.store(control, 2, end);
  buffer = Buffer.alloc(0);
  pending = false;
  if (Atomics.compareExchange(control, 0, 0, 1) !== 0) {
    abort();
    return;
  }
  Atomics.notify(control, 0);
});
port.on('message', (message: unknown) => {
  if (typeof message !== 'string' || pending || Atomics.load(control, 0) !== 0) {
    abort();
    return;
  }
  pending = true;
  child.stdin.write(`${message}\n`);
});
