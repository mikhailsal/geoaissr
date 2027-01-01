import { startActiveBotRound } from '../engine/reduce-test-fixtures.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, spyOn, test } from 'bun:test';
import { version } from '../../package.json';
import { GeoError } from '../errors.ts';
import { resolveAppPaths } from '../paths.ts';
import { initInstallation } from '../storage/installation.ts';
import { saveSettings } from '../storage/settings.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { formatProfileToken } from '../../shared/profile-token.ts';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import type { HarnessCatalogEntry } from '../../shared/protocol.ts';
import type { BotRunner } from '../bots/runner.ts';
import type { RoomShell } from '../engine/shell.ts';
import type { TunnelManager } from '../tunnel/cloudflared.ts';
import {
  buildInitialSettings,
  runShutdownSequence,
  computeInitialTunnelView,
} from './start-runtime.ts';
import { waitPublicUrlReady } from '../tunnel/public-url.ts';
import { startGeoServer } from './start.ts';
import { parseStartArgs } from './preflight.ts';

function withTempAppEnv<T>(
  fn: (dirs: { root: string; configDir: string; dataDir: string }) => Promise<T>,
): Promise<T> {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-start-test-'));
  const configDir = path.join(root, 'config');
  const dataDir = path.join(root, 'data');
  const prevCfg = process.env.GEOAISSR_CONFIG_DIR;
  const prevData = process.env.GEOAISSR_DATA_DIR;
  process.env.GEOAISSR_CONFIG_DIR = configDir;
  process.env.GEOAISSR_DATA_DIR = dataDir;
  return fn({ root, configDir, dataDir }).finally(() => {
    if (prevCfg === undefined) delete process.env.GEOAISSR_CONFIG_DIR;
    else process.env.GEOAISSR_CONFIG_DIR = prevCfg;
    if (prevData === undefined) delete process.env.GEOAISSR_DATA_DIR;
    else process.env.GEOAISSR_DATA_DIR = prevData;
    rmSync(root, { recursive: true, force: true });
  });
}

test('buildInitialSettings disables saved enabled slot when harness is unavailable in live catalog', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-init-settings-'));
  try {
    const file = path.join(root, 'settings.json');
    const saved = createDefaultSettings();
    saved.bots = [
      {
        id: 'bot-1',
        name: 'Кодекс',
        color: 'p-4',
        harness: 'codex',
        model: 'gpt-6-luna',
        effort: 'low',
        moveLimit: 4,
        imageSize: 400,
        budgetSec: 120,
        personalityPreset: 'neutral',
        personalityText: '',
        difficultyPreset: 'amateur',
        enabled: true,
      },
    ];
    saveSettings(file, saved);
    const catalog: HarnessCatalogEntry[] = [
      { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku'] },
      {
        id: 'codex',
        available: false,
        reason: 'Not signed in',
        readsOwnerFiles: false,
        models: ['gpt-6-luna'],
      },
      {
        id: 'agy',
        available: false,
        reason: 'Hidden',
        readsOwnerFiles: true,
        models: ['gemini-3.8-flash-low'],
      },
    ];
    const res = buildInitialSettings({
      settingsFile: file,
      cli: parseStartArgs([]),
      availableHarnesses: catalog,
      fakeMode: false,
    });
    expect(res.settings.bots[0]?.enabled).toBe(false);
    expect(res.settingsNotice).toContain('disabled');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Value: protects=a hand-edited settings.json keeps the growth start inside the match; fails_when=the start stays past the last round, so no round grows and the lobby hint names the wrong reason; why_new=the lobby clamp runs only on a host update; seam=settings file → initial settings; no_claim=the lobby clamp (round-growth.test.ts)
test('buildInitialSettings moves a saved growth start past the last round into the match', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-init-growth-'));
  try {
    const file = path.join(root, 'settings.json');
    const build = (rounds: number) => {
      saveSettings(file, { ...createDefaultSettings(), rounds, roundGrowthStartRound: 5 });
      return buildInitialSettings({
        settingsFile: file,
        cli: parseStartArgs([]),
        availableHarnesses: [],
        fakeMode: true,
      }).settings;
    };
    expect(build(3)).toMatchObject({ rounds: 3, roundGrowthStartRound: 3 });
    expect(build(1)).toMatchObject({ rounds: 1, roundGrowthStartRound: 2 });
    expect(build(10)).toMatchObject({ rounds: 10, roundGrowthStartRound: 5 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Value: protects=a saved Detective whose eyes CLI is missing is disabled with a reason naming the eyes, and still starts in fake mode; fails_when=only the brain's harness is checked or the reason loses the eyes prefix; why_new=the existing case covers only a missing brain harness; seam=none; no_claim=real harness detection (catalog is hand-built).
test('buildInitialSettings disables a saved Detective whose eyes harness is missing', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-init-eyes-'));
  try {
    const file = path.join(root, 'settings.json');
    const saved = createDefaultSettings();
    saved.bots = [
      {
        id: 'bot-1',
        name: 'Сыщик',
        color: 'p-4',
        harness: 'claude',
        model: 'haiku',
        effort: 'low',
        moveLimit: 4,
        imageSize: 400,
        budgetSec: 120,
        playStyle: 'detective',
        eyes: { harness: 'codex', model: 'gpt-6-luna' },
        personalityPreset: 'neutral',
        personalityText: '',
        difficultyPreset: 'amateur',
        enabled: true,
      },
    ];
    saveSettings(file, saved);
    const catalog: HarnessCatalogEntry[] = [
      { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku'] },
      {
        id: 'codex',
        available: false,
        reason: 'Not signed in',
        readsOwnerFiles: false,
        models: [],
      },
    ];
    const build = (fakeMode: boolean) =>
      buildInitialSettings({
        settingsFile: file,
        cli: parseStartArgs([]),
        availableHarnesses: catalog,
        fakeMode,
      }).settings.bots[0];
    expect(build(false)).toMatchObject({
      enabled: false,
      disabledReason: 'Detective eyes: Not signed in',
    });
    // Fake mode launches no CLI, so nothing is missing.
    expect(build(true)?.enabled).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildInitialSettings renames old default names and expands saved model aliases', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-init-names-'));
  try {
    const file = path.join(root, 'settings.json');
    const saved = createDefaultSettings();
    const slot = (id: string, name: string, model: string): (typeof saved.bots)[number] => ({
      id,
      name,
      color: 'p-4',
      harness: 'codex',
      model,
      effort: 'low',
      moveLimit: 4,
      imageSize: 400,
      budgetSec: 120,
      personalityPreset: 'neutral',
      personalityText: '',
      difficultyPreset: 'amateur',
      enabled: true,
    });
    saved.bots = [
      slot('bot-1', 'ИИ Кодекс', 'gpt-6-luna'),
      slot('bot-2', 'Gemini-3.8-flash', 'gemini-3.8-flash-low'),
      {
        ...slot('bot-3', 'Гена', 'haiku'),
        harness: 'claude',
        lastVisionCheck: {
          passed: true,
          elapsedMs: 9000,
          model: 'haiku',
          effort: 'low',
          imageSize: 400,
          checkedAt: '2026-11-14T08:00:00.000Z',
        },
      },
    ];
    saveSettings(file, saved);
    const res = buildInitialSettings({
      settingsFile: file,
      cli: parseStartArgs([]),
      availableHarnesses: [],
      fakeMode: true,
    });
    expect(res.settings.bots.map((b) => b.name)).toEqual([
      'GPT 6 Luna',
      'Gemini 3.8 Flash',
      'Гена',
    ]);
    // A saved alias becomes the full id (a custom name stays) and its vision check still counts.
    expect(res.settings.bots[2]?.model).toBe('claude-haiku-5-5');
    expect(res.settings.bots[2]?.lastVisionCheck?.model).toBe('claude-haiku-5-5');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// protects=configured limits reach startup, summaries, and the live start gate; fails_when=defaults override saved ceilings or settings reload without a restart; no_claim=does not exercise paid Google requests.
test('startGeoServer reads quota ceilings once at startup and reports percentages', async () => {
  await withTempAppEnv(async ({ configDir }) => {
    const settingsFile = path.join(configDir, 'settings.json');
    const settings = { ...createDefaultSettings(), quotaCeilings: { panoLoads: 1 } };
    saveSettings(settingsFile, settings);
    initInstallation(resolveAppPaths(), 'rehearsal');
    const logs = spyOn(console, 'log');
    const cli = { ...parseStartArgs(['--fake', '--no-tunnel', '--no-open']), port: 0 };
    let srv: Awaited<ReturnType<typeof startGeoServer>> | undefined;
    try {
      srv = await startGeoServer(cli, { skipClientBuild: true });
      expect(srv.shell.getState().quotaSummary.panoCeiling).toBe(1);
      expect(srv.shell.getState().quotaSummary.sufficient).toBe(false);
      expect(logs.mock.calls.flat().join('\n')).toContain(
        'Static 0/8000 (0%), Pano 0/1 (0%), Maps 0/8000 (0%)',
      );
      saveSettings(settingsFile, { ...settings, quotaCeilings: { panoLoads: 40 } });
      expect(srv.shell.getState().quotaSummary.panoCeiling).toBe(1);
      await srv.stop();
      srv = await startGeoServer(cli, { skipClientBuild: true });
      expect(srv.shell.getState().quotaSummary.panoCeiling).toBe(40);
      expect(srv.shell.getState().quotaSummary.sufficient).toBe(true);
    } finally {
      await srv?.stop();
      logs.mockRestore();
    }
  });
});

// protects=loaded profile codes and invitations stay private in actual startup crash diagnostics;
// fails_when=the crash console bypasses registered credentials or accepted display variants leak;
// why_new=permanent profiles add loaded secrets outside the original invitation-only crash coverage;
// seam=none; no_claim=isolated fake startup and native crash handler, not process-signal delivery.
test('startGeoServer rejects concurrent second server on same dataDir and writes redacted crash logs', async () => {
  await withTempAppEnv(async ({ dataDir }) => {
    const profile = await new ProfileStore(path.join(dataDir, 'profiles.json')).create({
      nick: 'Private fixture',
      color: 'p-1',
      role: 'host',
    });
    const variants = [
      profile.profileToken,
      formatProfileToken(profile.profileToken).toUpperCase(),
      profile.profileToken.match(/.{4}/g)?.join(' \t') ?? profile.profileToken,
    ];
    initInstallation(resolveAppPaths(), 'rehearsal');
    const errors = spyOn(console, 'error').mockImplementation(() => {});
    let srv: Awaited<ReturnType<typeof startGeoServer>> | undefined;
    try {
      srv = await startGeoServer(
        { ...parseStartArgs(['--fake', '--no-tunnel', '--no-open']), port: 0 },
        {
          skipClientBuild: true,
        },
      );
      let lockErr: unknown = null;
      try {
        await startGeoServer(
          { ...parseStartArgs(['--fake', '--no-tunnel', '--no-open']), port: 0 },
          {
            skipClientBuild: true,
          },
        );
      } catch (err) {
        lockErr = err;
      }
      expect(lockErr).toBeInstanceOf(GeoError);
      expect((lockErr as GeoError).code).toBe('GEO_ALREADY_RUNNING');

      const hz = await fetch(`${srv.baseUrl}/healthz`);
      expect(hz.status).toBe(200);
      expect(await hz.json()).toEqual({
        ok: true,
        version,
        rooms: 1,
        activeMatches: 0,
        playersOnline: 0,
      });

      const crash = await srv.simulateCrash(
        new Error(
          `boom token=${srv.hostToken} guest=${srv.guestToken} profiles=${variants.join(' | ')}`,
        ),
      );
      expect(crash.exitCode).toBe(70);
      expect(existsSync(crash.crashFile)).toBe(true);
      const crashContent = readFileSync(crash.crashFile, 'utf8');
      const credentials = [srv.hostToken, srv.guestToken, ...variants];
      const consoleOutput = errors.mock.calls.flat().join('\n');
      expect(credentials.some((value) => consoleOutput.includes(value))).toBe(false);
      expect(credentials.some((value) => crashContent.includes(value))).toBe(false);
    } finally {
      await srv?.stop();
      errors.mockRestore();
    }
  });
});

test('startGeoServer --public-url validates DNS + /healthz readiness and masks tokens', async () => {
  await withTempAppEnv(async () => {
    let buildRan = false;
    const terminal: string[] = [];
    const output = spyOn(console, 'log').mockImplementation((line: unknown) => {
      terminal.push(String(line));
    });
    const srv = await startGeoServer(
      {
        ...parseStartArgs(['--fake', '--public-url', 'https://play.geo-test.example', '--no-open']),
        port: 0,
      },
      {
        buildClientFn: () => {
          buildRan = true;
          return Promise.resolve(12);
        },
        fetchImpl: (url) => {
          if (url.includes('dns-query')) {
            return Promise.resolve(Response.json({ Answer: [{ data: '203.0.113.10' }] }));
          }
          return Promise.resolve(Response.json({ ok: true }));
        },
      },
    ).finally(() => {
      output.mockRestore();
    });
    try {
      expect(buildRan).toBe(true);
      expect(srv.inviteUrl).toBe(`https://play.geo-test.example/#t=${srv.guestToken}`);
      const expectedOwner = `https://play.geo-test.example/?entry=owner#t=${srv.hostToken}`;
      expect(terminal.some((line) => line.endsWith(expectedOwner))).toBe(true);
      const tunnel = srv.shell.getState().tunnel;
      expect(tunnel.status).toBe('ready');
      expect(tunnel.inviteUrl === srv.inviteUrl).toBe(true);
      expect(JSON.stringify(tunnel).includes(srv.hostToken)).toBe(false);
      srv.shell.dispatch({
        type: 'tunnel_updated',
        tunnel: { ...tunnel, status: 'error', inviteUrl: null },
      });
      expect(srv.inviteUrl).toBeNull();
      srv.shell.dispatch({ type: 'tunnel_updated', tunnel });
      expect(srv.inviteUrl).toBe(tunnel.inviteUrl);
    } finally {
      await srv.stop();
    }
  });
});

test('shutdown stops the front door before bots and releases the lock even if a step throws', async () => {
  const order: string[] = [];
  const pipeline = {
    httpServer: {
      stop: () => {
        order.push('http');
        throw new Error('already stopped');
      },
    },
    shell: {
      dispose: () => order.push('shell'),
      flushMatchWrites: () => Promise.resolve(void order.push('history')),
    } as unknown as RoomShell,
    botRunner: {
      close: () => {
        order.push('bots');
        return Promise.reject(new Error('kill failed'));
      },
    } as unknown as BotRunner,
  };
  await runShutdownSequence({
    pipeline,
    tunnel: { stop: () => Promise.resolve(void order.push('tunnel')) } as unknown as TunnelManager,
    releaseLock: () => order.push('lock'),
  });
  expect(order).toEqual(['http', 'shell', 'bots', 'tunnel', 'history', 'lock']);
});

test('stop() is idempotent: a second call waits for the same shutdown and the lock is released', async () => {
  await withTempAppEnv(async ({ dataDir }) => {
    const srv = await startGeoServer(
      { ...parseStartArgs(['--fake', '--no-tunnel', '--no-open']), port: 0 },
      { skipClientBuild: true },
    );
    const first = srv.stop();
    await srv.stop();
    expect(existsSync(path.join(dataDir, 'run', 'server.lock'))).toBe(false);
    await first;
  });
});

test('unverified public addresses never expose guest invitations', async () => {
  const publicUrl = 'https://proxy.example';
  const cli = parseStartArgs(['--public-url', publicUrl]);
  expect(computeInitialTunnelView(cli, 'guest', 3000).inviteUrl).toBeNull();
  const statuses: string[] = [];
  const result = await waitPublicUrlReady({
    publicUrl,
    guestToken: 'guest',
    isStopped: () => true,
    onStatus: (status) => {
      statuses.push(status.status);
      expect(status.inviteUrl).toBeNull();
    },
  });
  expect(result.inviteUrl).toBeNull();
  expect(statuses).toEqual(['checking', 'error']);
});

test('custom URL retries after a late success misses startup and stops after recovery', async () => {
  let now = 0;
  let healthy = true;
  const pending: (() => Promise<void>)[] = [];
  const statuses: string[] = [];
  const recovered: (string | null)[] = [];
  const warning = await waitPublicUrlReady({
    publicUrl: 'https://game.example',
    guestToken: 'guest',
    isStopped: () => false,
    now: () => now,
    onStatus: (tv) => statuses.push(tv.status),
    onRecovered: (tv) => recovered.push(tv.inviteUrl),
    scheduleRetry: (retry) => pending.push(retry),
    fetchImpl: (url) => {
      if (!url.endsWith('/healthz'))
        return Promise.resolve(Response.json({ Answer: [{ data: '192.0.2.1' }] }));
      now = 60_001;
      return Promise.resolve(Response.json({ ok: healthy }));
    },
  });
  expect(warning.inviteUrl).toBeNull();
  expect(statuses).toEqual(['checking', 'error']);
  healthy = false;
  await pending.shift()?.();
  expect(pending).toHaveLength(1);
  healthy = true;
  await pending.shift()?.();
  expect(statuses).toEqual(['checking', 'error', 'ready']);
  expect(recovered).toEqual(['https://game.example/#t=guest']);
  expect(pending).toHaveLength(0);
});

// Generated by /ship (Step 7).
// Value: protects=returning host identity across migration and server restart;
// fails_when=legacy mode opens migrated data or account login loses the original host;
// why_new=store reload alone does not start the HTTP server; seam=none;
// no_claim=production data compatibility (synthetic profile and fake services).
test('migrated host must restart in rooms mode and can sign back in', async () => {
  await withTempAppEnv(async ({ dataDir }) => {
    const host = await new ProfileStore(path.join(dataDir, 'profiles.json')).create({
      nick: 'Returning host',
      diagnosticsAccepted: true,
      color: 'p-2',
      role: 'host',
    });
    initInstallation(resolveAppPaths(), 'rehearsal');
    const launch = (rooms: boolean) =>
      startGeoServer(
        {
          ...parseStartArgs(['--fake', '--no-open', '--no-tunnel', ...(rooms ? ['--rooms'] : [])]),
          port: 0,
        },
        { skipClientBuild: true },
      );
    const post = (origin: string, route: string, body: Record<string, string>) =>
      fetch(`${origin}/api/account/${route}`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const credentials = { login: 'returning', password: 'fixture-password' };
    const first = await launch(true);
    try {
      expect(
        (await post(first.baseUrl, 'enroll', { ...credentials, code: host.profileToken })).status,
      ).toBe(200);
    } finally {
      await first.stop();
    }
    const refusal = await launch(false).then(
      async (unexpected) => {
        await unexpected.stop();
        return null;
      },
      (error: unknown) => error,
    );
    if (!(refusal instanceof GeoError)) throw new Error('Expected a legacy startup refusal');
    expect(refusal.code).toBe('GEO_INVALID_ARGS');
    expect(refusal.causeDetail).toContain('--rooms');
    const reopened = await launch(true);
    try {
      const response = await post(reopened.baseUrl, 'login', credentials);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        account: { profileId: host.profileId, canHost: true, nick: host.nick },
      });
    } finally {
      await reopened.stop();
    }
  });
});

// Value: protects=public room startup and private bootstrap; fails_when=launch bypasses readiness;
// why_new=legacy startup uses a different banner; seam=mock DNS and HTTPS; no_claim=live routing.
test('rooms checks DNS and HTTPS before announcing the origin and opening private bootstrap', async () => {
  await withTempAppEnv(async () => {
    const origin = 'https://rooms.geo-test.example';
    const events: string[] = [];
    const output = spyOn(console, 'log').mockImplementation((line: unknown) => {
      if (String(line).includes(origin)) events.push(String(line));
    });
    const srv = await startGeoServer(
      { ...parseStartArgs(['--fake', '--rooms', '--public-url', origin]), port: 0 },
      {
        skipClientBuild: true,
        fetchImpl: (url) => {
          events.push(url);
          return Promise.resolve(
            Response.json(
              url.endsWith('/healthz') ? { ok: true } : { Answer: [{ data: '203.0.113.10' }] },
            ),
          );
        },
        openBrowserFn: (url) => events.push(url),
      },
    ).finally(() => {
      output.mockRestore();
    });
    try {
      const privateUrl = `${origin}/#bootstrap=${srv.hostToken}`;
      expect(events[0]).toContain('name=rooms.geo-test.example');
      expect(events.slice(1)).toEqual([
        `${origin}/healthz`,
        `Rooms: ${origin}`,
        `Owner login (private link): ${privateUrl}`,
        privateUrl,
      ]);
      expect(srv.inviteUrl).toBe(origin);
    } finally {
      await srv.stop();
    }
  });
});

// Value: protects=room settings precedence; fails_when=operator defaults replace room edits;
// why_new=cutover creates a fresh room; seam=temporary settings files; no_claim=live harnesses.
test('room settings inherit only when missing and keep their own write status', async () => {
  await withTempAppEnv(({ configDir, dataDir }) => {
    const opts = {
      settingsFile: path.join(dataDir, 'settings.json'),
      fallbackSettingsFile: path.join(configDir, 'settings.json'),
      cli: parseStartArgs(['--fake', '--rooms', '--no-tunnel']),
      availableHarnesses: [],
      fakeMode: true,
    };
    saveSettings(opts.fallbackSettingsFile, { ...createDefaultSettings(), rounds: 3 });
    const inherited = buildInitialSettings(opts);
    expect(inherited.settings.rounds).toBe(3);
    expect(inherited.settingsOutcomeStatus).toBe('missing');
    saveSettings(opts.settingsFile, { ...inherited.settings, rounds: 4 });
    expect(buildInitialSettings(opts).settings.rounds).toBe(4);
    return Promise.resolve();
  });
});

test('startup preserves eleven enabled slots and one disabled preset across settings writes', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-full-settings-'));
  try {
    const settingsFile = path.join(root, 'settings.json');
    const saved = createDefaultSettings();
    const [slot] = startActiveBotRound(saved).settings.bots;
    if (!slot) throw new Error('Missing bot');
    saved.bots = Array.from({ length: 12 }, (_, i) => ({
      ...slot,
      id: `slot-${i}`,
      name: `Player ${i}`,
      enabled: i !== 3,
    }));
    saveSettings(settingsFile, saved);
    const opts = {
      settingsFile,
      cli: parseStartArgs(['--no-tunnel'], {}),
      availableHarnesses: FAKE_HARNESS_CATALOG,
      fakeMode: false,
    };
    const initial = buildInitialSettings(opts);
    expect(initial.settingsOutcomeStatus).toBe('ok');
    expect(initial.settings.bots.map(({ id, enabled }) => ({ id, enabled }))).toEqual(
      saved.bots.map(({ id, enabled }) => ({ id, enabled })),
    );
    saveSettings(settingsFile, initial.settings);
    expect(buildInitialSettings(opts).settings.bots).toEqual(initial.settings.bots);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
