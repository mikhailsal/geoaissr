import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TelemetryReport } from '../../shared/telemetry';
import { openRoundMenu, roundMapReady, startIsolatedFakeServer } from './helpers';
import { capture } from './results-screens';
import { closeLobbyDialog, openLobbyDialog, openOwnProfile } from './lobby-navigation';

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
  await page.getByTestId('diagnostics-consent').check();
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

function watchEntry(page: Page): string[] {
  const actions: string[] = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const frame = JSON.parse(payload) as { type: string; diagnosticsAccepted?: boolean };
      if (
        frame.type === 'join' ||
        frame.type === 'accept_diagnostics' ||
        frame.diagnosticsAccepted
      ) {
        actions.push(frame.type);
      }
    });
  });
  return actions;
}

async function readDisclosure(details: Locator): Promise<void> {
  await expect(details.getByText(/обязательна для игры/u)).toBeVisible();
  for (const text of [
    'сервер игры',
    'игровым именем и ID',
    'Внешние сервисы аналитики',
    'описания ошибок',
    'частоты кадров',
    'Браузер',
    'операционную систему',
    'размеры экрана',
    'видеокарты',
    'Google Карт',
    'код ошибки',
    'не удаляет журналы автоматически',
  ])
    await expect(details).toContainText(text);
  await expect(details).not.toContainText(/хост/iu);
  await expect(details.locator('input, button, [role="switch"]')).toHaveCount(0);
}

async function noPreference(page: Page): Promise<void> {
  await expect(page.getByTestId('diagnostics-consent')).toHaveCount(0);
  await expect(page.getByRole('switch', { name: /диагностик/iu })).toHaveCount(0);
  await expect(page.getByText(/Отправлять диагностику/iu)).toHaveCount(0);
}

async function inspectSettings(page: Page): Promise<void> {
  const dialog = await openLobbyDialog(page, 'Настройки партии');
  const summary = dialog.locator('summary').filter({ hasText: /^Диагностика$/u });
  await summary.click();
  await readDisclosure(
    dialog.locator('details').filter({ has: page.locator('summary', { hasText: 'Диагностика' }) }),
  );
  await noPreference(page);
  await closeLobbyDialog(dialog);
  await openOwnProfile(page);
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeVisible();
  await noPreference(page);
  await expect(page.getByText(/диагностик/iu)).toHaveCount(0);
  await page.keyboard.press('Escape');
}

async function keyboardDisclosure(page: Page): Promise<void> {
  const box = page.getByRole('checkbox', {
    name: 'Согласен на отправку диагностики на сервер игры',
    exact: true,
  });
  await expect(box).not.toBeChecked();
  const info = page.getByRole('button', { name: 'О диагностике' });
  const tip = page.getByRole('tooltip');
  await info.hover();
  await expect(tip).toBeVisible();
  await info.click();
  await expect(tip).toBeVisible();
  await box.hover();
  await box.focus();
  await expect(tip).toBeHidden();
  await box.press('Tab');
  await expect(info).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(tip).toContainText('Создание комнаты не даёт доступа к этим данным');
  await info.press('Escape');
  await expect(tip).toBeHidden();
  await info.press('Enter');
  await expect(tip).toBeVisible();
  await info.press('Tab');
  const summary = page.locator('summary').filter({ hasText: /^Подробнее$/u });
  await expect(summary).toBeFocused();
  await summary.press('Enter');
  await readDisclosure(page.locator('details').filter({ has: summary }));
  await expect(box).not.toBeChecked();
  await capture(page, 'standalone-diagnostics-disclosure');
  await summary.press('Enter');
}

// A draft and an old opt-out must neither authorize a join nor suppress reports after entry.
test('standalone registration requires explicit consent and settings stay read-only', async ({
  page,
  context,
}) => {
  const room = await startIsolatedFakeServer({ rounds: 1, shortRoundIntro: true });
  try {
    const frames = watchTelemetry(page);
    const actions = watchEntry(page);
    await page.addInitScript(() => {
      localStorage.setItem('geoaissr.telemetry', 'off');
      const key = `geoaissr:profile:${location.origin}`;
      if (!localStorage.getItem(key))
        localStorage.setItem(
          key,
          JSON.stringify({
            profileId: '4bb23a53-e08c-4354-9ae8-f63fa6ff4d43',
            nick: 'Черновик',
            color: 'p-1',
          }),
        );
    });
    await page.setViewportSize({ width: 1280, height: 1440 });
    await page.goto(room.hostUrl);
    const name = page.getByLabel('Ваше имя');
    await name.fill('Хост');
    await name.press('Enter');
    const submit = page.getByRole('button', { name: 'Войти', exact: true });
    await expect(submit).toBeDisabled();
    const other = await context.newPage();
    await other.goto(room.baseUrl);
    await other.evaluate(() => {
      localStorage.setItem('geoaissr.telemetry', 'on');
    });
    await keyboardDisclosure(page);
    await other.evaluate(() => {
      localStorage.setItem('geoaissr.telemetry', 'off');
    });
    await other.close();
    await dispatchFailures(page);
    await expect(submit).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Настройки партии' })).toHaveCount(0);
    expect(actions).toEqual([]);
    expect(frames).toEqual([]);
    expect(logged(room.dataDir)).toEqual([]);
    await enter(page);
    expect(actions).toEqual(['join']);
    await expect
      .poll(() => logged(room.dataDir).map(({ report }) => report.kind))
      .toContain('setup');
    await expect.poll(() => frames.length).toBeGreaterThan(0);
    await inspectSettings(page);
    await page.reload();
    await waitForLobby(page);
    await noPreference(page);
    await expect
      .poll(() => logged(room.dataDir).filter(({ report }) => report.kind === 'setup'))
      .toHaveLength(2);
    expect(actions).toEqual(['join']);
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    await roundMapReady(page);
    await openRoundMenu(page);
    await expect(page.getByRole('menuitem', { name: 'Завершить партию' })).toBeVisible();
    await noPreference(page);
    await expect(page.getByText(/диагностик/iu)).toHaveCount(0);
    expect(logged(room.dataDir).map(({ report }) => report.kind)).not.toContain('error');
  } finally {
    await room.stop();
  }
});

const host = {
  profileId: 'returning-host',
  profileToken: '0123456789abcdef0123456789abcdef',
  nick: 'Север',
  color: 'p-1',
  role: 'host',
};
const guest = {
  profileId: 'returning-guest',
  profileToken: 'abcdef0123456789abcdef0123456789',
  nick: 'Юг',
  color: 'p-2',
  role: 'guest',
};

async function pendingEntry(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Подтвердите вход' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Язык интерфейса' })).toBeDisabled();
  const box = page.getByTestId('diagnostics-consent');
  await expect(box).not.toBeChecked();
  await page.getByRole('button', { name: 'О диагностике' }).tap();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toBeHidden();
  await expect(box).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Войти', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Настройки партии' })).toHaveCount(0);
  await dispatchFailures(page);
}

async function confirmEntry(page: Page): Promise<void> {
  await page.getByTestId('diagnostics-consent').tap();
  await page.getByRole('button', { name: 'Войти', exact: true }).tap();
  await waitForLobby(page);
  await noPreference(page);
}

async function byCode(page: Page, code: string): Promise<void> {
  await page.getByLabel('Код профиля').fill(code);
  await page.getByRole('button', { name: 'Войти по коду', exact: true }).click();
}

// Neither a cached credential nor another player's acceptance authorizes a legacy profile.
test('restored and code-based players acknowledge once each, including after restart', async ({
  browser,
}) => {
  const room = await startIsolatedFakeServer({ rounds: 1 });
  const page = await ruPage(browser, { hasTouch: true });
  try {
    writeFileSync(
      join(room.dataDir, 'profiles.json'),
      JSON.stringify({ version: 1, profiles: [host, guest] }),
    );
    await room.restart();
    await page.addInitScript((profile) => {
      if (sessionStorage.getItem('fixtureLoaded')) return;
      sessionStorage.setItem('fixtureLoaded', 'yes');
      localStorage.setItem('geoaissr.telemetry', 'on');
      localStorage.setItem(
        `geoaissr:profile:${location.origin}`,
        JSON.stringify({ ...profile, version: 2 }),
      );
    }, host);
    const actions = watchEntry(page);
    const frames = watchTelemetry(page);
    await page.goto(room.baseUrl);
    await pendingEntry(page);
    expect(actions).toEqual([]);
    expect(frames).toEqual([]);
    expect(logged(room.dataDir)).toEqual([]);
    await confirmEntry(page);
    expect(actions).toEqual(['accept_diagnostics']);
    const setups = () =>
      logged(room.dataDir)
        .filter(({ report }) => report.kind === 'setup')
        .map(({ name }) => name);
    await expect.poll(setups).toEqual([host.nick]);
    await openOwnProfile(page);
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page.getByLabel('Код профиля')).toBeVisible();
    const sent = frames.length;
    expect(sent).toBeGreaterThan(0);
    await byCode(page, guest.profileToken);
    await expect(page.getByRole('heading', { name: 'Подтвердите вход' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Язык интерфейса' })).toBeDisabled();
    await page.getByRole('button', { name: 'Выйти', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Язык интерфейса' })).toBeEnabled();
    await byCode(page, guest.profileToken);
    await pendingEntry(page);
    await expect(page.getByText(host.nick, { exact: true })).toHaveCount(0);
    expect(actions).toEqual(['accept_diagnostics']);
    expect(frames).toHaveLength(sent);
    expect(logged(room.dataDir).map(({ name }) => name)).not.toContain(guest.nick);
    await confirmEntry(page);
    expect(actions).toEqual(['accept_diagnostics', 'accept_diagnostics']);
    await expect.poll(setups).toEqual([host.nick, guest.nick]);
    expect(frames.length).toBeGreaterThan(sent);
    await page.close();
    await room.restart();
    const fresh = await ruPage(browser);
    try {
      const repeat = watchEntry(fresh);
      await fresh.goto(room.baseUrl);
      await byCode(fresh, guest.profileToken);
      await waitForLobby(fresh);
      await noPreference(fresh);
      expect(repeat).toEqual([]);
      await expect.poll(setups).toEqual([host.nick, guest.nick, guest.nick]);
    } finally {
      await fresh.close();
    }
  } finally {
    if (!page.isClosed()) await page.close();
    await room.stop();
  }
});
