import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { legacyCountryLabel } from '../../shared/legacy-countries';
import type { BotSlotConfig, MatchRecord } from '../../shared/storage-schemas';

// Keep test builders on the current model, but seed legacy histories in the v2 disk format.
export function legacyMatchJson(match: MatchRecord): string {
  return JSON.stringify({
    ...match,
    version: 2,
    rounds: match.rounds.map(({ countryName, ...round }) => ({
      ...round,
      countryNameRu: legacyCountryLabel(countryName),
    })),
  });
}

export interface StartedFakeApp {
  baseUrl: string;
  alternateBaseUrl: string;
  dataDir: string;
  hostUrl: string;
  guestUrl: string;
  restart: () => Promise<void>;
  stop: () => Promise<void>;
}

type QuotaCounts = { staticRequests: number; panoLoads: number; mapLoads: number };

function writeTestSettings(
  configDir: string,
  rounds: number,
  seedBot: boolean,
  quotaCeilings?: Partial<QuotaCounts>,
  bots?: BotSlotConfig[],
  roundDurationSec = 60,
): void {
  const settings = {
    version: 2,
    rounds,
    roundDurationSec,
    moveEnabled: true,
    map: 'standard',
    region: 'world',
    aiWaitWindowSec: 5,
    ...(quotaCeilings ? { quotaCeilings } : {}),
    bots:
      bots ??
      (seedBot
        ? [
            {
              id: 'bot-e2e-1',
              name: 'Клод',
              color: 'p-4',
              enabled: true,
              harness: 'claude',
              model: 'haiku',
              effort: 'low',
              moveLimit: 1,
              imageSize: 400,
              budgetSec: 60,
              difficultyPreset: 'amateur',
              personalityPreset: 'braggart',
              personalityText: '',
            },
          ]
        : []),
  };
  writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf8');
}

function waitForUrls(proc: ChildProcess): Promise<{ hostUrl: string; guestUrl: string }> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    let hostUrl = '';
    let guestUrl = '';
    const timer = setTimeout(() => {
      reject(new Error(`Server did not print URLs in time. Output:\n${buffer}`));
    }, 35_000);

    const onChunk = (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      const hostMatch = /Ссылка хоста:\s+(http\S+)/.exec(buffer);
      const guestMatch = /Приглашение гостям:\s+(http\S+)/.exec(buffer);
      if (hostMatch?.[1] && guestMatch?.[1]) {
        hostUrl = hostMatch[1];
        guestUrl = guestMatch[1];
        clearTimeout(timer);
        resolve({ hostUrl, guestUrl });
      }
    };
    proc.stdout?.on('data', onChunk);
    proc.stderr?.on('data', onChunk);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code ?? -1}:\n${buffer}`));
    });
  });
}

type FakeProcessOptions = Pick<
  FakeServerOptions,
  'pagesAssetBase' | 'shortRoundIntro' | 'nmpzTiles'
>;

function launchFakeProcess(
  configDir: string,
  dataDir: string,
  port: number,
  opts?: FakeProcessOptions,
): ChildProcess {
  return spawn('bun', ['run', 'test/fixtures/browser-server.ts', String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      GEOAISSR_CONFIG_DIR: configDir,
      GEOAISSR_DATA_DIR: dataDir,
      GEOAISSR_FIXTURE_ASSET_BASE: opts?.pagesAssetBase,
      GEOAISSR_FIXTURE_NMPZ_TILES: opts?.nmpzTiles ? '1' : undefined,
      GEOAISSR_FIXTURE_SHORT_ROUND_INTRO: opts?.shortRoundIntro ? '1' : undefined,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function stopFakeProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      resolve();
    }, 3_000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    proc.kill('SIGTERM');
  });
}

const PORT_TAKEN = /EADDRINUSE|address already in use|is port \d+ in use|уже занят/i;

/**
 * Relaunches the fixture server on a port it just freed. Another parallel worker may take the
 * port in between, so a start that exits early with a taken-port message is retried for about
 * two seconds, then fails with an error that names the port.
 */
async function relaunchOnPort(
  configDir: string,
  dataDir: string,
  port: number,
  opts?: FakeProcessOptions,
): Promise<{ proc: ChildProcess; hostUrl: string; guestUrl: string }> {
  const attempts = 5;
  let lastError = '';
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const proc = launchFakeProcess(configDir, dataDir, port, opts);
    try {
      return { proc, ...(await waitForUrls(proc)) };
    } catch (err) {
      await stopFakeProcess(proc);
      lastError = err instanceof Error ? err.message : String(err);
      if (!PORT_TAKEN.test(lastError)) throw err;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(
    `Cannot restart the fake server: port ${port} taken by another process.\n${lastError}`,
  );
}

interface FakeServerOptions {
  nmpzTiles?: boolean;
  shortRoundIntro?: boolean;
  pagesAssetBase?: string;
  seedBot?: boolean;
  rounds?: number;
  quotaCeilings?: Partial<QuotaCounts>;
  initialQuota?: QuotaCounts;
  initialMatches?: MatchRecord[];
  unreadableHistory?: boolean;
  bots?: BotSlotConfig[];
  roundDurationSec?: number;
}

/** Writes the settings, history and quota files the fixture server starts from. */
function seedFixtureFiles(configDir: string, dataDir: string, opts?: FakeServerOptions): void {
  if (opts?.unreadableHistory) {
    mkdirSync(path.join(dataDir, 'matches.jsonl'), { recursive: true });
  }
  if (opts?.seedBot || opts?.rounds !== undefined || opts?.quotaCeilings || opts?.bots) {
    mkdirSync(configDir, { recursive: true });
    writeTestSettings(
      configDir,
      opts.rounds ?? 2,
      Boolean(opts.seedBot),
      opts.quotaCeilings,
      opts.bots,
      opts.roundDurationSec,
    );
  }
  if (opts?.initialMatches) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(dataDir, 'profiles.json'),
      JSON.stringify({ version: 1, profiles: [] }),
    );
    writeFileSync(
      path.join(dataDir, 'matches.jsonl'),
      opts.initialMatches.map(legacyMatchJson).join('\n') + '\n',
      'utf8',
    );
  }
  if (opts?.initialQuota) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      path.join(dataDir, 'quota.json'),
      JSON.stringify({
        version: 1,
        month: new Date().toISOString().slice(0, 7),
        ...opts.initialQuota,
      }),
      'utf8',
    );
  }
}

export async function startIsolatedFakeServer(opts?: FakeServerOptions): Promise<StartedFakeApp> {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-pw-e2e-'));
  const [configDir, dataDir] = [path.join(root, 'config'), path.join(root, 'data')];
  seedFixtureFiles(configDir, dataDir, opts);
  let proc = launchFakeProcess(configDir, dataDir, 0, opts);

  let hostUrl = '';
  let guestUrl = '';
  try {
    ({ hostUrl, guestUrl } = await waitForUrls(proc));
  } catch (err) {
    proc.kill('SIGKILL');
    rmSync(root, { recursive: true, force: true });
    throw err;
  }
  const parsed = new URL(hostUrl);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;

  return {
    baseUrl,
    alternateBaseUrl: `${parsed.protocol}//${parsed.hostname === 'localhost' ? '127.0.0.1' : 'localhost'}:${parsed.port}`,
    dataDir,
    get hostUrl() {
      return hostUrl;
    },
    get guestUrl() {
      return guestUrl;
    },
    restart: async () => {
      await stopFakeProcess(proc);
      const port = Number(parsed.port || 80);
      ({ proc, hostUrl, guestUrl } = await relaunchOnPort(configDir, dataDir, port, opts));
    },
    stop: async () => {
      await stopFakeProcess(proc);
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export async function assertAxeClean(page: Page, screenLabel: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(severe, `${screenLabel} axe violations: ${JSON.stringify(severe)}`).toHaveLength(0);
}

/** Waits until the round shutter starts to open: only then the guess map takes keys and focus. */
export async function roundMapReady(page: Page): Promise<void> {
  await expect(page.locator('.map-dock:not([inert])')).toHaveCount(1, { timeout: 12_000 });
}

/** A round keeps sound, profile and invitation behind one menu button; other screens show them. */
export async function openRoundMenu(page: Page): Promise<void> {
  const trigger = page.locator('.host-menu-bar.collapsed .menu-trigger');
  if ((await trigger.count()) === 0) return;
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
}

export async function closeRoundMenu(page: Page): Promise<void> {
  const trigger = page.locator('.host-menu-bar.collapsed .menu-trigger');
  if ((await trigger.getAttribute('aria-expanded')) === 'true') await trigger.click();
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(ok).toBe(true);
}

export function trackMapLoadedMessages(page: Page): { getCount: () => number } {
  let count = 0;
  page.on('websocket', (ws) => {
    ws.on('framesent', (frame) => {
      if (typeof frame.payload !== 'string') return;
      try {
        const parsed = JSON.parse(frame.payload) as { type?: string };
        if (parsed.type === 'map_loaded') {
          count += 1;
        }
      } catch {
        // Ignore non-JSON frames
      }
    });
  });
  return { getCount: () => count };
}
