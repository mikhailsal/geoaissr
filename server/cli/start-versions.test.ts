import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { detectAllHarnesses } from '../bots/adapters/index.ts';
import {
  cacheVersionProbes,
  defaultCommandProbe,
  type CommandProbe,
} from '../bots/adapters/shared.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { isProcessAlive } from '../proc/lock.ts';
import { saveHarnessVerifiedEntry } from '../storage/harness-verified.ts';
import { collectHarnessVersionWarnings } from './start-runtime.ts';

test('startup stops a stuck version probe and still warns for the next changed CLI', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-versions-'));
  try {
    const file = path.join(dir, 'harness-verified.json');
    for (const id of ['claude', 'codex', 'agy'] as const) {
      saveHarnessVerifiedEntry(file, id, {
        cliVersion: '1.0',
        verifiedAt: '2026-11-12T00:00:00Z',
        deliveryMode: id === 'agy' ? 'file' : 'mcp',
      });
    }
    const cli = path.join(dir, 'claude');
    // A finite fallback keeps a broken timeout from hanging CI. exec leaves no child behind.
    writeFileSync(cli, `#!/bin/sh\ntrap '' TERM\necho partial\nexec /bin/sleep 2\n`, {
      mode: 0o755,
    });
    const calls: string[] = [];
    const probe: CommandProbe = (binary, args, timeoutMs) => {
      calls.push(binary);
      expect(args).toEqual(['--version']);
      expect(timeoutMs).toBe(100);
      if (binary === 'claude') {
        const start = performance.now();
        const result = defaultCommandProbe(cli, args, timeoutMs);
        expect(performance.now() - start).toBeLessThan(1800);
        expect(result.found).toBe(true);
        expect(result.status).not.toBe(0);
        return result;
      }
      const stdout = binary === 'codex' ? '2.0\nextra line' : '  ';
      return { found: true, status: 0, stdout, stderr: '' };
    };
    const catalog = collectHarnessVersionWarnings(FAKE_HARNESS_CATALOG, file, false, probe, 100);
    expect(calls).toEqual(['claude', 'codex', 'agy']);
    expect(catalog[0]?.versionWarning).toBeUndefined();
    expect(catalog[1]?.versionWarning).toContain('(2.0)');
    expect(catalog[1]?.versionWarning).toContain('(1.0)');
    expect(catalog[2]?.versionWarning).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('detection kills a stuck wrapper and its child and reuses the next CLI version', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-wrapper-'));
  try {
    const wrapper = path.join(dir, 'codex');
    // Both processes ignore TERM. The child inherits the pipes and has a finite fallback.
    writeFileSync(
      wrapper,
      `#!/bin/sh
trap '' TERM
echo partial
/bin/sleep 8 &
echo "$!" > "$0.pid"
wait
`,
      { mode: 0o755 },
    );
    const agy = path.join(dir, 'agy');
    writeFileSync(agy, '#!/bin/sh\necho 2.0\necho extra\n', { mode: 0o755 });
    const versions: string[] = [];
    const probe = cacheVersionProbes((binary, args) => {
      if (args[0] !== '--version' || binary === 'claude') {
        return { found: false, status: null, stdout: '', stderr: '' };
      }
      versions.push(binary);
      return defaultCommandProbe(binary === 'codex' ? wrapper : agy, args, 300);
    });
    const file = path.join(dir, 'harness-verified.json');
    saveHarnessVerifiedEntry(file, 'agy', {
      cliVersion: '1.0',
      verifiedAt: '2026-11-12T00:00:00Z',
      deliveryMode: 'file',
    });
    const start = performance.now();
    const detected = detectAllHarnesses(probe);
    const catalog = collectHarnessVersionWarnings(detected, file, false, probe);
    expect(performance.now() - start).toBeLessThan(4000);
    expect(versions).toEqual(['codex', 'agy']);
    expect(catalog.find((h) => h.id === 'codex')?.available).toBe(false);
    expect(catalog.find((h) => h.id === 'agy')?.versionWarning).toContain('(2.0)');
    const child = Number(readFileSync(`${wrapper}.pid`, 'utf8'));
    expect(child).toBeGreaterThan(1);
    const deadline = performance.now() + 1000;
    while (isProcessAlive(child) && performance.now() < deadline) await Bun.sleep(10);
    expect(isProcessAlive(child)).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
  test(`version helper cleans up a detached wrapper and child on ${signal}`, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-interrupt-'));
    const helper = path.join(import.meta.dir, '../bots/adapters/version-probe.ts');
    const ready = path.join(dir, 'pids');
    // Publish both PIDs before interruption. A finite sleep bounds leaks even on regression.
    const script = `trap '' TERM INT HUP
/bin/sleep 10 &
echo "$$ $!" > pending
/bin/mv pending pids
wait`;
    const probe = Bun.spawn([process.execPath, helper, '8000', '/bin/sh', '-c', script], {
      cwd: dir,
      stdout: 'ignore',
      stderr: 'inherit',
    });
    try {
      const start = performance.now();
      while (!(await Bun.file(ready).exists()) && performance.now() - start < 4000) {
        await Bun.sleep(10);
      }
      const pids = readFileSync(ready, 'utf8').trim().split(' ').map(Number);
      expect(pids).toHaveLength(2);
      for (const pid of pids) expect(isProcessAlive(pid)).toBe(true);

      // Signal only this helper, never the test runner's process group.
      probe.kill(signal);
      expect(await probe.exited).toBe(1);
      const deadline = performance.now() + 2000;
      while (pids.some(isProcessAlive) && performance.now() < deadline) await Bun.sleep(10);
      for (const pid of pids) expect(isProcessAlive(pid)).toBe(false);
      expect(performance.now() - start).toBeLessThan(7000);
    } finally {
      if (probe.exitCode === null && probe.signalCode === null) probe.kill('SIGTERM');
      await probe.exited;
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
