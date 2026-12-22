import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defaultCommandProbe, type CommandProbe } from '../bots/adapters/shared.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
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
        const result = defaultCommandProbe(cli, args, timeoutMs);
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
