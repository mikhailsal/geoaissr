import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TelemetryReport } from '../../shared/telemetry';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { openOwnProfile } from './lobby-navigation';

interface Entry {
  name: string;
  connectionId: string;
  version: string;
  report: TelemetryReport;
}

function logged(dataDir: string): Entry[] {
  const dir = join(dataDir, 'logs');
  const entries: Entry[] = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.jsonl')) continue;
    const lines = readFileSync(join(dir, file), 'utf8').split('\n');
    // Only read complete records while the fixture is still appending.
    for (const line of lines.slice(0, -1)) {
      const record = JSON.parse(line) as { event: string; data: Entry };
      if (record.event === 'client_telemetry') entries.push(record.data);
    }
  }
  return entries;
}

function watchTelemetry(page: Page): string[] {
  const frames: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload) as { type: string };
      if (frame.type === 'telemetry') frames.push(payload);
    });
  });
  return frames;
}

async function waitForLobby(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Настройки партии', exact: true })).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
  await expect(page.locator('article canvas[data-avatar-renderer]').first()).toBeVisible();
}

async function enter(page: Page): Promise<void> {
  await page.getByLabel('Ваше имя').fill('Хост');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await waitForLobby(page);
}

async function dispatchFailures(page: Page): Promise<void> {
  await page.evaluate(() => {
    const error = new Error(
      'Paint failed for private@example.org https://example.org/?token=hiddenKey',
    );
    error.stack = `Error: ${error.message}\n    at paint (https://example.org/private/app.js?token=hiddenKey:3:9)`;
    for (let i = 0; i < 2; i++) {
      window.dispatchEvent(new ErrorEvent('error', { message: error.message, error }));
    }
    window.dispatchEvent(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: error,
      }),
    );
  });
}

// Value: the actual browser, socket and host log agree, without enabling the local frame meter.
// Synthetic failures exercise the window listeners; the rates are summaries, not a benchmark.
test('the host receives setup, renderer, redacted failures and lobby rates on round start', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const frames = watchTelemetry(page);
    await page.goto(room.hostUrl);
    await enter(page);
    const version = page.getByTitle('Версия игры');
    await expect(version).toHaveAttribute('aria-pressed', 'false');
    const label = await version.innerText();
    const entries = (): Entry[] => logged(room.dataDir);
    await expect
      .poll(() => entries().map(({ report }) => report.kind))
      .toEqual(expect.arrayContaining(['setup', 'renderer']));
    await dispatchFailures(page);
    await expect
      .poll(() =>
        entries().flatMap(({ report }) =>
          report.kind === 'error' && report.screen === 'lobby' ? [report.source] : [],
        ),
      )
      .toEqual(expect.arrayContaining(['error', 'rejection']));
    expect(entries().map(({ report }) => report)).toContainEqual(
      expect.objectContaining({ kind: 'error', source: 'error', screen: 'lobby', count: 2 }),
    );
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await roundMapReady(page);
    const lobby = () =>
      entries()
        .map(({ report }) => report)
        .find((report) => report.kind === 'fps' && report.screen === 'lobby');
    await expect.poll(lobby).toBeDefined();
    const summary = lobby();
    if (summary?.kind !== 'fps') throw new Error('No lobby summary');
    expect(summary.pageFps).toBeGreaterThan(0);
    expect(summary.avatarFps).toBeGreaterThan(0);
    expect(summary.avatars).toBeGreaterThan(0);
    expect(summary.canvasWidth).toBeGreaterThan(0);
    expect(summary.canvasHeight).toBeGreaterThan(0);
    const setup = entries().filter(({ report }) => report.kind === 'setup');
    expect(setup).toHaveLength(1);
    expect(setup[0]).toMatchObject({
      name: 'Хост',
      version: label.replace(/^v/u, ''),
      report: { ...page.viewportSize(), reducedMotion: false },
    });
    expect(new Set(entries().map((entry) => entry.connectionId)).size).toBe(1);
    const wire = frames.map((payload) => JSON.parse(payload) as { report: TelemetryReport });
    expect(wire.map((frame) => frame.report.kind)).toEqual(
      expect.arrayContaining(['setup', 'renderer', 'error', 'fps']),
    );
    const sensitive = /private@example|example\.org|hiddenKey|\/private\//u;
    expect(frames.join('\n')).not.toMatch(sensitive);
    expect(JSON.stringify(entries())).not.toMatch(sensitive);
  } finally {
    await room.stop();
  }
});

// Value: opt-out suppresses collection before the first join and survives a fresh connection.
// Re-enable on the same socket so an inert listener cannot make the silence assertion pass.
test('diagnostics respect the join and profile switches across reloads', async ({ page }) => {
  const room = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const frames = watchTelemetry(page);
    await page.goto(room.hostUrl);
    const toggle = page.getByRole('switch', { name: 'Отправлять диагностику', exact: true });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await enter(page);
    await dispatchFailures(page);
    await openOwnProfile(page);
    await expect(toggle).not.toBeChecked();
    expect(frames).toHaveLength(0);
    await toggle.check();
    await expect
      .poll(() => logged(room.dataDir).map((entry) => entry.report.kind))
      .toContain('setup');
    await expect.poll(() => frames.length).toBeGreaterThan(0);
    await toggle.uncheck();
    await expect(toggle).not.toBeChecked();
    const sent = frames.length;
    await dispatchFailures(page);
    await page.reload();
    await waitForLobby(page);
    await openOwnProfile(page);
    await expect(toggle).not.toBeChecked();
    await page.keyboard.press('Escape');
    await dispatchFailures(page);
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await roundMapReady(page);
    expect(frames).toHaveLength(sent);
    expect(logged(room.dataDir).map(({ report }) => report.kind)).not.toContain('error');
  } finally {
    await room.stop();
  }
});

test('the diagnostics switch follows changes from another tab before joining', async ({
  page,
  context,
}) => {
  const room = await startIsolatedFakeServer({ rounds: 1 });
  try {
    const other = await context.newPage();
    await page.goto(room.hostUrl);
    await other.goto(room.hostUrl);
    const label = { name: 'Отправлять диагностику', exact: true };
    const toggle = page.getByRole('switch', label);
    await expect(toggle).toBeChecked();
    await other.getByRole('switch', label).uncheck();
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(other.getByRole('switch', label)).toBeChecked();
    await other.close();
  } finally {
    await room.stop();
  }
});
