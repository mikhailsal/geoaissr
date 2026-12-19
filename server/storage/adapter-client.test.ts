import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveAppPaths } from '../paths.ts';
import { buildId } from './identity.ts';
import { stableProjector } from './receipts.ts';
import { contractDigest, writers } from './write-contract.ts';
import { AdapterClient } from './adapter-client.ts';

function fixture(): { dir: string; client: AdapterClient } {
  const dir = mkdtempSync(path.join(tmpdir(), 'adapter-transport-'));
  mkdirSync(path.join(dir, 'server/cli'), { recursive: true });
  writeFileSync(
    path.join(dir, 'server/cli/storage-adapter.ts'),
    `
import { createInterface } from 'node:readline';
let count = 0;
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line);
  count++;
  if (request.op === 'hang') continue;
  if (request.op === 'large') { console.log(JSON.stringify({ok:true,value:'я'.repeat(9 * 1024 * 1024)})); continue; }
  if (request.op === 'project' && request.payload === 'invalid') {
    console.log(JSON.stringify({ok:false,code:'write_rejected'}));
    continue;
  }
  if (request.op === 'exit') process.exit(1);
  if (request.op === 'bad') { console.log('not json'); continue; }
  if (request.op === 'duplicate') { process.stdout.write('{"ok":true,"value":1}\\n{"ok":true,"value":2}\\n'); continue; }
  if (request.op === 'reject') { console.log(JSON.stringify({ok:false,code:'rejected'})); continue; }
  console.log(JSON.stringify({ok:true,value:{count,request,config:process.env.GEOAISSR_CONFIG_DIR,data:process.env.GEOAISSR_DATA_DIR,secret:process.env.ADAPTER_TEST_SECRET ?? null}}));
}
`,
  );
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    GEOAISSR_DATA_DIR: path.join(dir, 'data'),
  });
  return { dir, client: new AdapterClient(dir, paths) };
}

// Value: protects=persistent isolated child and protocol framing; fails_when=requests lose order or inherit secrets; no_claim=adapter business logic.
test('reuses one private adapter with only disposable roots', () => {
  process.env.ADAPTER_TEST_SECRET = crypto.randomUUID();
  const { dir, client } = fixture();
  try {
    expect(client.request('describe', undefined, undefined, 5000)).toEqual({
      count: 1,
      request: { v: 1, op: 'describe' },
      config: path.join(dir, 'config'),
      data: path.join(dir, 'data'),
      secret: null,
    });
    expect(client.request('project', { n: 1 }, 'profiles', 5000)).toEqual({
      count: 2,
      request: { v: 1, op: 'project', store: 'profiles', payload: { n: 1 } },
      config: path.join(dir, 'config'),
      data: path.join(dir, 'data'),
      secret: null,
    });
  } finally {
    client.close();
    delete process.env.ADAPTER_TEST_SECRET;
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=fail-closed protocol and process handling; fails_when=invalid replies or exit are accepted;
// why_new=an extra valid frame could be mistaken for the next reply; seam=none; no_claim=storage compatibility.
test('rejects malformed replies, explicit rejections and child exits', () => {
  for (const op of ['bad', 'duplicate', 'reject', 'exit']) {
    const { dir, client } = fixture();
    try {
      expect(() => client.request(op, undefined, undefined, 5000)).toThrow();
      expect(() => client.request('describe', undefined, undefined, 100)).toThrow();
    } finally {
      client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

// Value: protects=bounded per-write wait and cleanup; fails_when=a stalled adapter blocks or can be reused; no_claim=production deadline scheduling.
test('times out a stalled write and closes the transport', () => {
  const { dir, client } = fixture();
  try {
    client.request('describe', undefined, undefined, 5000);
    expect(() => client.request('hang', undefined, undefined, 50)).toThrow();
    expect(() => client.request('describe', undefined, undefined, 50)).toThrow();
  } finally {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=large inventories and independent write decisions; fails_when=reply truncation or one rejected write prevents later projections;
// why_new=malformed frames terminate the channel while valid refusals must not; seam=none; no_claim=unbounded memory.
test('large inventories and refused writes leave the adapter available', () => {
  const { dir, client } = fixture();
  try {
    expect(client.request('large')).toEqual('я'.repeat(9 * 1024 * 1024));
    expect(() => client.request('project', 'invalid', 'usage')).toThrow();
    expect(client.request('project', { n: 1 }, 'profiles')).toMatchObject({
      count: 3,
      request: { store: 'profiles', payload: { n: 1 } },
    });
  } finally {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=independent saves after an adapter exits; fails_when=a dead session disables later saves or reconnect trusts changed code;
// why_new=the low-level client must stay closed but the live writer needs a fresh verified session; seam=private child; no_claim=retrying a failed write.
test('a new write reconnects after child exit only to the pinned stable build', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'adapter-reconnect-'));
  try {
    mkdirSync(path.join(dir, 'server/cli'), { recursive: true });
    mkdirSync(path.join(dir, 'shared'));
    for (const file of ['bun.lock', 'shared/schema.ts', 'package.json'])
      writeFileSync(path.join(dir, file), '{}');
    const contracts = writers();
    writeFileSync(
      path.join(dir, 'server/cli/storage-adapter.ts'),
      `
import { createInterface } from 'node:readline';
import { buildId } from ${JSON.stringify(path.join(import.meta.dir, 'identity.ts'))};
for await (const line of createInterface({ input: process.stdin })) {
  const { op, payload } = JSON.parse(line);
  if (payload === 'exit') process.exit(1);
  const value = op === 'describe'
    ? {v:1, build:buildId(process.cwd()), writers:${JSON.stringify(contracts)}, migrations:[], irreversible:[]}
    : payload;
  console.log(JSON.stringify({ok:true,value}));
}
`,
    );
    const projector = stableProjector(dir, buildId(dir), contractDigest(contracts));
    const entry = { version: 1, harnesses: {} };
    try {
      expect(() => projector.project('harness', 'exit')).toThrow();
      expect(projector.project('harness', entry)).toEqual(entry);
      expect(() => projector.project('harness', 'exit')).toThrow();
      writeFileSync(path.join(dir, 'shared/schema.ts'), '// changed');
      expect(() => projector.project('harness', entry)).toThrow();
    } finally {
      projector.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
