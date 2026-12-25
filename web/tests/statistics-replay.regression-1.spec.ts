import { capture } from './results-screens';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { haversineDistanceKm } from '../../shared/score';
import {
  MATCH_RECORD_VERSION,
  profilesFileSchema,
  type MatchRecord,
} from '../../shared/storage-schemas';
import { assertAxeClean, startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { seedCharacterWins } from './statistics-wins';
import { clickArchivedPin } from './statistics-map';

const bot = { id: 'history-bot', name: 'Архивный ИИ', color: 'p-4', isAi: true } as const;
const point = { lat: 32, lng: 24 };
const target = { lat: 21, lng: 7 };
const explanation = 'Я выбрал эту точку по форме дорожных знаков.';

async function joinHost(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel('Ваше имя').fill('Наблюдатель');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Статистика', exact: true })).toBeVisible();
}

function seedLegacyMatch(server: StartedFakeApp): { logFile: string; match: MatchRecord } {
  const raw: unknown = JSON.parse(readFileSync(path.join(server.dataDir, 'profiles.json'), 'utf8'));
  const host = profilesFileSchema.parse(raw).profiles[0];
  if (!host) throw new Error('The synthetic host did not register');
  const now = Date.now() - 24 * 60 * 60 * 1000;
  const startedAt = new Date(now - 60_000).toISOString();
  const endedAt = new Date(now).toISOString();
  const participant = { totalScore: 3200, answeredRounds: 1, totalDistanceKm: 40, rank: 1 };
  const distanceKm = haversineDistanceKm(point, target);
  const match: MatchRecord = {
    version: MATCH_RECORD_VERSION,
    matchId: 'legacy-test',
    startedAt,
    endedAt,
    map: 'standard',
    region: 'world',
    plannedRounds: 2,
    playedRounds: 2,
    moveEnabled: true,
    participants: [
      {
        ...participant,
        id: 'old-host-seat',
        profileId: host.profileId,
        name: host.nick,
        color: host.color,
        isAi: false,
      },
      { ...participant, ...bot, totalDistanceKm: distanceKm, rank: 2 },
    ],
    humanVsAi: { visible: true, humansTotal: 3200, aiTotal: 3200 },
    rounds: [
      {
        roundNumber: 1,
        countryNameRu: 'Чад',
        targetLat: target.lat,
        targetLng: target.lng,
        humanWaitMs: null,
        bots: [
          {
            botId: bot.id,
            name: bot.name,
            harness: 'claude',
            model: 'test',
            hadGuessBeforeStop: true,
            timeToFirstGuessMs: 1000,
            timeToLastGuessMs: 1000,
            turnsUsed: 1,
            score: 3200,
            distanceKm,
            terminationReason: 'завершил ход',
          },
        ],
      },
      {
        roundNumber: 2,
        countryNameRu: 'Германия',
        targetLat: 52.52,
        targetLng: 13.405,
        humanWaitMs: null,
        bots: [],
      },
    ],
  };
  appendFileSync(path.join(server.dataDir, 'matches.jsonl'), JSON.stringify(match) + '\n');
  return { logFile: seedBotLog(server.dataDir, match), match };
}

function seedBotLog(dataDir: string, match: MatchRecord): string {
  const logTime = new Date(Date.parse(match.endedAt) - 1000).toISOString();
  const logDir = path.join(dataDir, 'logs');
  mkdirSync(logDir, { recursive: true });
  const logFile = path.join(logDir, `${logTime.slice(0, 10)}.jsonl`);
  writeFileSync(
    logFile,
    JSON.stringify({
      event: 'bot_tool_call',
      ts: logTime,
      data: {
        matchId: match.matchId,
        roundNumber: 1,
        slotId: bot.id,
        tool: 'final_guess',
        ok: true,
        durationMs: 1,
        args: { ...point, summary: explanation, finding: 'На втором кадре видны дорожные знаки.' },
      },
    }) + '\n',
  );
  return logFile;
}

function seedOverviewMatches(server: StartedFakeApp, base: MatchRecord): void {
  const first = base.rounds[0];
  if (!first) throw new Error('Missing replay fixture round');
  const matches = Array.from({ length: 12 }, (_, index): MatchRecord => {
    const endedAt = Date.parse(base.endedAt) + (index + 1) * 120_000;
    const country = index < 6 ? 'Франция' : index < 11 ? 'Япония' : 'Норвегия';
    const score = index < 6 ? 4130 : index < 11 ? 1120 : 4500;
    const participants = base.participants.map((p) => ({ ...p, totalScore: score }));
    return {
      ...base,
      map: 'cities',
      plannedRounds: 1,
      playedRounds: 1,
      startedAt: new Date(endedAt - 60_000).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
      participants,
      rounds: [
        {
          ...first,
          countryNameRu: country,
          answers: participants.map((p) => ({
            id: p.id,
            lat: index < 6 ? point.lat : 52.52,
            lng: index < 6 ? point.lng : 13.405,
            distanceKm: p.totalDistanceKm,
            roundScore: score,
            correctCountry: index < 6,
          })),
        },
      ],
    };
  });
  appendFileSync(
    path.join(server.dataDir, 'matches.jsonl'),
    matches.map((game) => JSON.stringify(game)).join('\n') + '\n',
  );
}

async function inspectRecoveredPin(page: Page, dialog: Locator, replay: Locator): Promise<void> {
  await clickArchivedPin(dialog.getByTestId('offline-results-map').locator('canvas'), bot.color);
  const botAnswer = replay.getByRole('button', { name: /Архивный ИИ.*ИИ/ });
  const reader = page.getByRole('dialog', { name: 'Рассуждения ИИ' });
  await expect(page.locator('.replay .answer').filter({ hasText: bot.name })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(reader.getByRole('article', { name: `Мысли ${bot.name}` })).toBeVisible();
  await expect(reader.getByText(explanation, { exact: true })).toBeVisible();
  await expect(reader.getByText(/Журнал восстановлен/)).toBeVisible();
  await reader.getByRole('button', { name: /^Ход за ходом/ }).click();
  await expect(reader.getByText(/На втором кадре видны дорожные знаки/)).toBeVisible();
  await assertAxeClean(page, 'Recovered journal reader');
  const evidenceDir = process.env.GEOAISSR_QA_EVIDENCE_DIR;
  if (evidenceDir) await page.screenshot({ path: path.join(evidenceDir, 'issue-001-after.jpg') });
  await page.keyboard.press('Escape');
  await expect(reader).toHaveCount(0);
  await expect(botAnswer).toBeFocused();
  await expect(botAnswer).toHaveAccessibleName(/Счёт после раунда 3\s200 За раунд \+3\s200/);
  await expect(botAnswer).not.toHaveAccessibleName(/Место \d+/);
}

// Regression: ISSUE-001 — a legacy replay hid players and dropped a recoverable bot pin.
// Found by /qa on 2026-11-29.
// Value: protects=old logs stay, and replay data recovered from them no longer needs them; fails_when=startup deletes a log by age or does not save recovered pins and journals; why_new=recent logs do not exercise age; seam=none.
test('legacy replay shows the entire roster and restores a verified bot answer', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    const { logFile, match } = seedLegacyMatch(server);
    seedOverviewMatches(server, match);
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
    utimesSync(logFile, old, old);
    const history = path.join(server.dataDir, 'matches.jsonl');
    const savedHistory = `${history}.saved`;
    renameSync(history, savedHistory);
    mkdirSync(history);
    await server.restart();
    expect(existsSync(logFile)).toBe(true);
    rmdirSync(history);
    renameSync(savedHistory, history);
    await server.restart();
    expect(existsSync(logFile)).toBe(true);
    rmSync(logFile);
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const strong = dialog.getByRole('heading', { name: 'Сильные страны' }).locator('..');
    const weak = dialog.getByRole('heading', { name: 'Над чем поработать' }).locator('..');
    await expect(strong).toContainText('Франция');
    await expect(weak).toContainText('Япония');
    await expect(strong).not.toContainText('Норвегия');
    await expect(dialog.getByRole('row', { name: /Города.*Весь мир/ })).toContainText('50%');
    await dialog.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    const legacy = dialog.getByRole('button', { name: /Стандартная.*с перемещением/ });
    await expect(legacy).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Показать ещё' }).click();
    await legacy.click();
    const replay = dialog.getByRole('region', { name: 'Разбор партии' });
    await expect(dialog.getByRole('region', { name: 'Счёт люди против ИИ' })).toContainText(
      'В этой партии лимит бонуса за страну не записан.',
    );
    const missingAnswer = replay.getByRole('button', {
      name: /Наблюдатель.*Данные раунда не сохранились/,
    });
    await expect(missingAnswer).toBeDisabled();
    await expect(missingAnswer).toHaveAccessibleName(/Накопленный счёт недоступен/);
    await inspectRecoveredPin(page, dialog, replay);
    await assertAxeClean(page, 'Legacy replay');
    await replay.getByRole('button', { name: /^Раунд 2/ }).click();
    await expect(replay.getByText('Германия', { exact: true })).toBeVisible();
    await expect(replay.getByText(explanation, { exact: true })).toHaveCount(0);
    await expect(page.getByText(explanation, { exact: true })).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

// Value: protects=mobile overview navigation straight to the highlighted round;
// fails_when=legacy data is treated as zero, the round resets to one or the summary overflows;
// why_new=history tests only click matches; seam=stored archive and fake game UI;
// no_claim=live Street View rendering.
test('mobile stats explain accuracy and open the second round from a pin highlight', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    const { match } = seedLegacyMatch(server);
    const second = match.rounds[1];
    if (!second) throw new Error('Missing round');
    second.answers = [
      {
        id: 'old-host-seat',
        lat: 52.52,
        lng: 13.405,
        distanceKm: 0,
        roundScore: 3200,
        correctCountry: true,
        privateGuessTrail: [point, { lat: 52.52, lng: 13.405 }],
        privatePinFeedback: { pointsChange: 300, bestEarlierGain: 0 },
      },
    ];
    writeFileSync(path.join(server.dataDir, 'matches.jsonl'), JSON.stringify(match) + '\n');
    await server.restart();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    const summary = dialog.getByRole('region', { name: 'Сводка' });
    await expect(summary).toContainText(/5\s000 из 5\s000/);
    await expect(summary).toContainText('В архиве есть неполные данные');
    await expect(summary).toContainText('Точное число пропусков неизвестно');
    await expect(summary).not.toContainText('Без ответа:');
    await summary.getByText('Как считаются результаты').click();
    await expect(summary.getByText(/Учтено ответов: 1 из 1/)).toBeVisible();
    const pins = dialog.getByRole('region', { name: 'Перемещения метки' });
    await expect(pins).toContainText('Последняя выгоднее');
    await expect(pins).toContainText('ближе к цели');
    await expect(dialog.getByText('Над чем поработать')).toHaveCount(0);
    await expect(pins).toContainText('+300 очков за 1 раунд');
    for (const panel of [summary, pins]) {
      expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
    await assertAxeClean(page, 'Mobile statistics overview');
    await page.route('**/api/statistics/matches/*', (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    await pins.getByRole('button', { name: /Самый большой выигрыш.*Германия/ }).click();
    await dialog.getByRole('button', { name: 'Повторить' }).click();
    const replay = dialog.getByRole('region', { name: 'Разбор партии' });
    await expect(dialog.locator('.replay-slot')).toBeFocused();
    await expect(replay.getByRole('button', { name: /Раунд 2 · Германия/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await dialog.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
    await expect(replay.getByRole('button', { name: /Раунд 1 · Чад/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await replay.getByRole('button', { name: /Раунд 2 · Германия/ }).click();
    await replay.getByRole('button', { name: /Раунд 1 · Чад/ }).click();
    await expect(replay.getByRole('button', { name: /Раунд 1 · Чад/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  } finally {
    await server.stop();
  }
});

// Value: protects=legacy guesses are neither scored as ties nor included in point means;
// fails_when=missing feedback is treated as zero or the verdict ignores mixed samples;
// why_new=coverage of old and recent rounds together; seam=real statistics route and overview;
// no_claim=the chart does not predict the next round.
for (const [label, delta] of [
  ['a legacy pin', undefined],
  ['a tie', 0],
  ['a loss', -200],
] as const) {
  test(`${label} retains separate comparison samples`, async ({ page }) => {
    const server = await startIsolatedFakeServer();
    try {
      await joinHost(page, server.hostUrl);
      const { match } = seedLegacyMatch(server);
      const [first, second] = match.rounds;
      if (!first || !second) throw new Error('Missing rounds');
      const answer = {
        id: 'old-host-seat',
        lat: 50,
        lng: 13,
        distanceKm: 50,
        roundScore: 3200,
        correctCountry: false,
        privateGuessTrail: [point, { lat: 50, lng: 13 }],
      };
      first.answers = [answer];
      const history = path.join(server.dataDir, 'matches.jsonl');

      if (delta !== undefined)
        second.answers = [
          { ...answer, privatePinFeedback: { pointsChange: delta, bestEarlierGain: -delta } },
        ];
      writeFileSync(history, JSON.stringify(match) + '\n');
      await server.restart();
      await page.goto(server.hostUrl);
      await page.getByRole('button', { name: 'Статистика', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Статистика' });
      const pins = dialog.getByRole('region', { name: 'Перемещения метки' });
      if (delta === undefined) {
        await expect(pins).toContainText('сохранились расстояния');
        await expect(pins).not.toContainText('Очки равны');
        await expect(pins).toContainText('дальше от цели');
      } else {
        await expect(pins).toContainText('Для части раундов известны только расстояния');
        await expect(pins).toContainText(delta === 0 ? 'По сумме ничья' : 'Первая выгоднее');
        await expect(pins).toContainText(delta === 0 ? /Очки равны\s*1/ : /Первая лучше\s*1/);
      }
      if (delta === -200) {
        await pins.getByRole('button', { name: /Самая большая потеря/ }).click();
        await expect(dialog.getByRole('button', { name: /Раунд 2 · Германия/ })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
      }
    } finally {
      await server.stop();
    }
  });
}

// Value: protects=closing statistics while loading a replay does not focus a removed dialog;
// fails_when=the aborted request resumes after unmount and reads dialog.open;
// why_new=the retry test leaves the modal mounted; seam=browser fetch; no_claim=server cancellation.
test('closing statistics cancels a pending replay cleanly', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    seedLegacyMatch(server);
    await server.restart();
    await page.goto(server.hostUrl);
    const errors: Error[] = [];
    page.on('pageerror', (e) => {
      errors.push(e);
    });
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    await dialog.getByRole('button', { name: 'Прошлые игры' }).click();
    const url = '**/api/statistics/matches/*';
    await page.route(
      url,
      () => {
        /* Leave the request pending until the dialog aborts it. */
      },
      { times: 1 },
    );
    const started = page.waitForRequest(url);
    const stopped = page.waitForEvent('requestfailed', (r) =>
      r.url().includes('/api/statistics/matches/'),
    );
    await dialog.getByRole('button', { name: /Стандартная.*с перемещением/ }).click();
    await started;
    await page.keyboard.press('Escape');
    await stopped;
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Статистика', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  } finally {
    await server.stop();
  }
});

// Value: protects=mobile country labels, sample counts and changing the comparison set;
// fails_when=country cards show unlabelled averages or comparison uses another player's history;
// why_new=the legacy test checks only ranking order; seam=seeded server history; no_claim=real player data.
test('country results and opponent comparisons explain shared rounds at phone width', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    const { match } = seedLegacyMatch(server);
    seedOverviewMatches(server, match);
    await server.restart();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const countries = dialog.getByRole('region', { name: 'Результаты по странам' });
    const france = countries.getByRole('heading', { name: 'Сильные страны' }).locator('..');
    await expect(france).toContainText('6 раз');
    await expect(france).toContainText('6 из 6 · 100%');
    await expect(france).toContainText('40 км');
    await expect(france).toContainText('Очков за раунд');
    const comparison = dialog.getByRole('region', { name: 'Сравнение с соперниками' });
    await expect(comparison).toContainText('Общих раундов: 12');
    await expect(comparison).toContainText('Где вы впереди');
    const select = comparison.getByRole('combobox', { name: 'С кем сравнить' });
    await select.selectOption({ label: 'Архивный ИИ · ИИ' });
    await expect(comparison).toContainText('Вы впереди: 12');
    await comparison.getByText('Разница по всем странам', { exact: false }).click();
    await expect(comparison).toContainText('Норвегия');
    await expect(dialog.getByRole('heading', { name: 'Какие страны вы путаете' })).toBeVisible();
    await assertAxeClean(page, 'Mobile country and opponent comparisons');
    await dialog
      .getByRole('combobox', { name: 'Чьи результаты' })
      .selectOption({ label: 'Архивный ИИ · ИИ' });
    await expect(comparison).toHaveCount(0);
    await expect(dialog.getByRole('heading', { name: 'Какие страны вы путаете' })).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

// Value: protects=two same-named opponents can be chosen independently; fails_when=labels collapse;
// why_new=the normal comparator has unique names; seam=separate bot identities on one map.
test('comparison distinguishes two bots sharing the same display name', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    const { match } = seedLegacyMatch(server);
    const other = match.participants.find((p) => p.isAi);
    if (!other) throw new Error('Missing bot');
    match.participants.push({ ...other, id: 'bot-copy', color: 'p-7', totalDistanceKm: 0 });
    seedOverviewMatches(server, match);
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const comparison = page.getByRole('region', { name: 'Сравнение с соперниками' });
    const select = comparison.getByRole('combobox', { name: 'С кем сравнить' });
    await select.selectOption({ label: 'Архивный ИИ · ИИ · фиолетовый' });
    await expect(comparison).toContainText('Вы впереди: 12');
    await select.selectOption({ label: 'Архивный ИИ · ИИ · изумрудный' });
    await expect(comparison).toContainText('Вы позади: 12');
  } finally {
    await server.stop();
  }
});

async function captureFullTrend(page: Page, chart: Locator, range: Locator) {
  await chart.scrollIntoViewIfNeeded();
  await capture(page, 'overview-all');
  await page.setViewportSize({ width: 375, height: 812 });
  await chart.scrollIntoViewIfNeeded();
  await expect(range).toHaveValue('61');
  await capture(page, 'overview-all-phone');
  await page.setViewportSize({ width: 1640, height: 994 });
}

async function checkChartRetryFromHistory(page: Page, dialog: Locator, chart: Locator) {
  const range = chart.getByRole('combobox', { name: 'Количество игр на графике' });
  await page.route('**/api/statistics?*', (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await range.selectOption('50');
  await expect(chart.getByRole('alert')).toContainText('Не удалось загрузить игры');
  await dialog.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
  await dialog.getByRole('button', { name: 'Показать ещё' }).click();
  await dialog.getByRole('button', { name: 'Обзор', exact: true }).click();
  await expect(range).toHaveValue('50');
  await expect(chart.getByRole('button', { name: /Открыть игру.*Очков за раунд/ })).toHaveCount(50);
  await range.selectOption('12');
}

// The first page covers twelve recent matches. Each dot must open its own game, including a miss.
test('the overview changes the game range independently of the metric and opens the newest round', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.setViewportSize({ width: 1640, height: 994 });
    await joinHost(page, server.hostUrl);
    const { match } = seedLegacyMatch(server);
    for (let i = 0; i < 5; i++) {
      seedOverviewMatches(server, {
        ...match,
        endedAt: new Date(Date.parse(match.endedAt) + i * 12 * 120_000).toISOString(),
      });
    }
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const chart = dialog.getByRole('region', { name: 'Динамика результатов' });
    await expect(chart.getByRole('button', { name: /Открыть игру.*Очков за раунд/ })).toHaveCount(
      12,
    );
    await capture(page, 'overview-desktop');
    await checkChartRetryFromHistory(page, dialog, chart);
    const players = dialog.getByRole('complementary', { name: 'Выбор игрока' });
    const sidebar = await players.boundingBox();
    expect(sidebar?.x).toBeLessThan((await chart.boundingBox())?.x ?? 0);
    await chart.getByRole('button', { name: 'Дистанция' }).click();
    await expect(
      chart.getByRole('button', { name: /Открыть игру.*Средняя дистанция/ }),
    ).toHaveCount(12);
    await chart.getByRole('button', { name: 'Страны' }).click();
    const points = chart.getByRole('button', { name: /Открыть игру.*В нужной стране/ });
    await expect(points).toHaveCount(12);
    await expect(points.first()).toHaveAccessibleName(/100%$/);
    await expect(points.last()).toHaveAccessibleName(/· 0%$/);
    const range = chart.getByRole('combobox', { name: 'Количество игр на графике' });
    await expect(range).toHaveValue('12');
    for (const size of [5, 30, 50, 61]) {
      await range.selectOption(String(size));
      // The earliest legacy game has no country data.
      await expect(points).toHaveCount(Math.min(60, size));
    }
    await chart.getByRole('button', { name: 'Очки' }).click();
    await expect(chart.getByRole('button', { name: /Открыть игру.*Очков за раунд/ })).toHaveCount(
      61,
    );
    await captureFullTrend(page, chart, range);
    await chart.getByRole('button', { name: 'Страны' }).click();
    await points.last().click();
    const replay = dialog.getByRole('region', { name: 'Разбор партии' });
    await expect(
      replay.getByRole('button', { name: 'Раунд 1 · Норвегия', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const games = dialog.getByRole('complementary', { name: 'Выбор партии' });
    await expect(games).toBeInViewport();
    expect((await games.boundingBox())?.width).toBe(sidebar?.width);
    await expect(players).toHaveCount(0);
    await games
      .getByRole('button', { name: /Города/ })
      .nth(1)
      .click();
    await expect(
      replay.getByRole('button', { name: 'Раунд 1 · Япония', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(games.getByRole('button', { pressed: true })).toContainText('Архивный ИИ');
    await expect(dialog.getByRole('button', { name: 'Профиль', exact: true })).toBeInViewport();
    await capture(page, 'history-switch');
    await dialog.getByRole('button', { name: 'К списку игр' }).click();
    await capture(page, 'history-desktop');
    await checkPlayerSwitchRetry(page, dialog, games);
  } finally {
    await server.stop();
  }
});

async function checkPlayerSwitchRetry(page: Page, dialog: Locator, games: Locator) {
  // A failed player switch must not leave the previous history actionable.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.route('**/api/statistics?*', (route) => route.fulfill({ status: 503 }), {
    times: 1,
  });
  await dialog
    .getByRole('combobox', { name: 'Чьи результаты' })
    .selectOption({ label: 'Архивный ИИ · ИИ' });
  await expect(dialog.getByText('Не удалось загрузить статистику.')).toBeVisible();
  await expect(games.getByRole('region', { name: 'Прошлые игры' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Повторить' }).click();
  await expect(dialog.getByRole('heading', { name: 'Архивный ИИ', exact: true })).toBeVisible();
}

// The full list includes small samples and ties without mixing gains and losses.
test('expanded comparisons keep the most positive and negative countries in separate columns', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.setViewportSize({ width: 1640, height: 994 });
    await joinHost(page, server.hostUrl);
    const { match } = seedLegacyMatch(server);
    const first = match.rounds[0];
    if (!first) throw new Error('Missing round');
    const cases: [string, number][] = [
      ['Италия', 3000],
      ['Япония', 10],
      ['Германия', 1000],
      ['Канада', 0],
      ['Франция', 40],
    ];
    const rounds = cases.map(([countryNameRu, km], i) => ({
      ...first,
      roundNumber: i + 1,
      countryNameRu,
      bots: [],
      answers: match.participants.map((p) => ({
        id: p.id,
        lat: point.lat,
        lng: point.lng,
        distanceKm: p.isAi ? km : 40,
        roundScore: 3200,
        correctCountry: false,
      })),
    }));
    const game: MatchRecord = {
      ...match,
      matchId: 'compare-signs',
      playedRounds: rounds.length,
      plannedRounds: rounds.length,
      rounds,
    };
    appendFileSync(path.join(server.dataDir, 'matches.jsonl'), JSON.stringify(game) + '\n');
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Сравнение с соперниками' });
    await panel.getByText('Разница по всем странам', { exact: false }).click();
    const ahead = panel.getByRole('heading', { name: 'Где вы впереди' }).locator('..');
    const behind = panel.getByRole('heading', { name: 'Где вы отстаёте' }).locator('..');
    await expect(ahead.getByRole('listitem')).toHaveText([/Италия/, /Германия/]);
    await expect(behind.getByRole('listitem')).toHaveText([/Канада/, /Япония/]);
    await expect(panel.getByRole('heading', { name: 'Поровну' }).locator('..')).toContainText(
      'Франция',
    );
    expect((await ahead.boundingBox())?.x).toBeLessThan((await behind.boundingBox())?.x ?? 0);
    await panel.evaluate((node) => {
      node.scrollIntoView({ block: 'start' });
    });
    await capture(page, 'comparison-desktop');
  } finally {
    await server.stop();
  }
});

// A ten-round archive must fit beside the history sidebar with its totals and bonus details.
function seedWideMatrix(server: StartedFakeApp, humansOnly = false) {
  const { match } = seedLegacyMatch(server);
  const [host, rival] = match.participants;
  if (!host || !rival) throw new Error('Missing seats');
  const names = [
    'Сербия',
    'Индия',
    'Бразилия',
    'Чехия',
    'Испания',
    'Италия',
    'Перу',
    'Монголия',
    'Канада',
    'США',
  ];
  const seats = [
    host,
    rival,
    { ...rival, name: 'Артемона', id: 'third', color: 'p-3' as const, isAi: false },
  ];
  const rounds = names.map((countryNameRu, i) => ({
    roundNumber: i + 1,
    countryNameRu,
    targetLat: 50,
    targetLng: 40,
    humanWaitMs: null,
    bots: [],
    answers: seats.map((seat, j) => ({
      id: seat.id,
      lat: 51,
      lng: 40 + j,
      distanceKm: 120 + j,
      roundScore: 2900 - j * 310 + (i % 3 === j ? 1500 : 0),
      countryBonusPoints: i % 3 === j ? 1234 : 0,
      correctCountry: i % 3 === j,
    })),
  }));
  const participants = seats.map((seat, j) => ({
    ...seat,
    rank: j + 1,
    answeredRounds: names.length,
    totalDistanceKm: (120 + j) * names.length,
    totalScore: rounds.reduce((sum, r) => sum + (r.answers[j]?.roundScore ?? 0), 0),
  }));
  const wide: MatchRecord = {
    ...match,
    playedRounds: names.length,
    countryBonus: { countryBonusEnabled: true, countryMultiplier: 1.45, countryScoreCap: 6200 },
    plannedRounds: names.length,
    participants,
    rounds,
    roundGrowth: { roundGrowthEnabled: true, roundGrowthStartRound: 2, roundGrowthPercent: 5 },
    humanVsAi: { visible: true, humansTotal: 32000, aiTotal: 30400 },
  };
  if (humansOnly) {
    wide.participants = participants.map((p) => (p.isAi ? { ...p, isAi: false, name: 'Боря' } : p));
    wide.humanVsAi = { visible: false, humansTotal: 0, aiTotal: 0 };
    delete wide.countryBonus;
  }
  writeFileSync(path.join(server.dataDir, 'matches.jsonl'), JSON.stringify(wide) + '\n');
}

test('ten rounds fit the desktop archive with aligned scores, bonuses and two team tracks', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.setViewportSize({ width: 1580, height: 1050 });
    await joinHost(page, server.hostUrl);
    seedWideMatrix(server);
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    await stats
      .getByRole('complementary', { name: 'Выбор партии' })
      .getByRole('button', { name: /Стандартная/ })
      .click();
    const matrix = stats.getByRole('region', { name: 'Очки по раундам' });
    const plot = stats.getByRole('region', { name: 'График мест' });
    await expect(plot.getByText('Р10', { exact: true })).toBeVisible();
    // No player reached the cap. The replay must still use all ten grown maxima.
    const teams = stats.getByRole('region', { name: 'Счёт люди против ИИ' });
    await expect(teams.locator('.limits')).toHaveAttribute('title', /Максимум за партию.*77\s980/);
    const totals = stats.getByRole('region', { name: 'Очки за партию', exact: true });
    await expect(totals.locator('.legend strong')).toHaveText(['44,9%', '39%', '35%']);
    await expect(totals.locator('.combined strong')).toHaveText('39,6%');
    await expect(matrix.locator('.bonus')).toHaveCount(10);
    // The other two pins in each round are explicit misses, not zero-gain hits.
    const misses = matrix.locator('td:has(.earned):not(:has(.bonus))');
    await expect(misses).toHaveCount(20);
    await expect(matrix.locator('.bonus-zero')).toHaveCount(0);
    await expect(misses.getByText(/за страну|Страна угадана/)).toHaveCount(0);
    await expect(misses.getByTitle(/за страну|Страна угадана/)).toHaveCount(0);
    await expect(matrix.getByRole('columnheader', { name: 'Итого' })).toBeVisible();
    await expect(
      stats.getByRole('region', { name: 'Счёт люди против ИИ' }).locator('.track'),
    ).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const target of [
      plot,
      matrix.locator('.table-scroll'),
      ...(await matrix.locator('.participant-name').all()),
    ]) {
      await expect
        .poll(() => target.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    }
    const earned = matrix.locator('tbody tr').first().locator('.earned');
    await expect(earned).toHaveCount(10);
    const tops = await earned.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().top),
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
    await capture(page, 'archive-ten-rounds');
    await matrix.scrollIntoViewIfNeeded();
    await capture(page, 'archive-ten-scores');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await stats.getByRole('button', { name: 'К разбору', exact: true }).click();
    const replay = stats.getByRole('region', { name: 'Разбор партии' });
    await expect(replay).toBeInViewport({ ratio: 1 });
    await capture(page, 'archive-ten-columns');
  } finally {
    await server.stop();
  }
});

test('three human players share one continuous score bar in a legacy match', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.setViewportSize({ width: 1580, height: 1050 });
    await joinHost(page, server.hostUrl);
    seedWideMatrix(server, true);
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    await stats
      .getByRole('complementary', { name: 'Выбор партии' })
      .getByRole('button', { name: /Стандартная/ })
      .click();
    const scores = stats.getByRole('region', { name: 'Очки за партию' });
    const bar = scores.getByRole('img', { name: /Всего набрано/ });
    await expect(bar).toHaveCount(1);
    await expect(bar.locator('.track')).toHaveCount(3);
    await expect(stats.getByText(/Шкала приблизительная/)).toBeVisible();
    await expect(scores.locator('.legend strong')).toHaveText(['≈55,7%', '≈48,3%', '≈43,4%']);
    await expect(scores.locator('.combined strong')).toHaveText('≈49,1%');
    for (const width of [1580, 375]) {
      await page.setViewportSize({ width, height: 1050 });
      await bar.scrollIntoViewIfNeeded();
      const continuous = await bar.evaluate((el) => {
        const box = el.getBoundingClientRect();
        let edge = box.left;
        for (const part of Array.from(el.children)) {
          const rect = part.getBoundingClientRect();
          if (rect.top !== box.top || rect.width <= 0 || rect.left !== edge) return false;
          edge = rect.right;
        }
        return edge < box.right;
      });
      expect(continuous).toBe(true);
      await capture(page, 'shared-score-' + String(width));
    }
  } finally {
    await server.stop();
  }
});

function seedWinTable(server: StartedFakeApp): void {
  const { match } = seedLegacyMatch(server);
  const [host, ai] = match.participants;
  const round = match.rounds[0];
  const botRound = round?.bots[0];
  if (!host || !ai || !round || !botRound) throw new Error('Missing standings fixture');
  // The first opponent appears only outside the initial twelve-game history window.
  const games = Array.from({ length: 15 }, (_, index): MatchRecord => {
    const early = index < 3;
    const botId = early ? 'early-seat' : ai.id;
    const name = early ? 'Атлас' : ai.name;
    const model = early ? 'atlas-mini' : 'meridian/compass-v2';
    const botWins = index < 2 || (index >= 3 && index < 7);
    const tied = index === 14;
    const humansTotal = botWins ? 2100 : 3200;
    const aiTotal = botWins || tied ? 3200 : 2100;
    const end = Date.parse(match.endedAt) + index * 120_000;
    return {
      ...match,
      matchId: `standings-${String(index)}`,
      startedAt: new Date(end - 60_000).toISOString(),
      endedAt: new Date(end).toISOString(),
      plannedRounds: 1,
      playedRounds: 1,
      participants: [
        { ...host, totalScore: humansTotal, rank: botWins ? 2 : 1 },
        { ...ai, id: botId, name, totalScore: aiTotal, rank: botWins || tied ? 1 : 2 },
      ],
      humanVsAi: { visible: true, humansTotal, aiTotal },
      rounds: [{ ...round, bots: [{ ...botRound, botId, name, model, score: aiTotal }] }],
    };
  });
  writeFileSync(
    path.join(server.dataDir, 'matches.jsonl'),
    games.map((game) => JSON.stringify(game)).join('\n') + '\n',
  );
}

// Value: protects=all-time standings survive player and section changes;
// fails_when=the client uses the visible page, selected seat, or credits a shared first;
// why_new=existing archive tests cover individual results only; seam=synthetic match records.
test('win table spans the archive and preserves the selected player in history', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    const open = page.getByRole('button', { name: 'Статистика', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const wins = dialog.getByRole('button', { name: 'Таблица побед' });
    await open.click();
    await wins.click();
    await expect(dialog.getByText('Пока нет завершённых партий с соперниками.')).toBeVisible();
    await page.goto('about:blank');
    seedWinTable(server);
    await server.restart();
    await page.goto(server.hostUrl);
    await open.click();
    await wins.click();
    const byModel = dialog.getByRole('button', { name: 'По моделям', exact: true });
    await byModel.click();
    const table = dialog.getByRole('table', { name: 'Таблица побед' });
    const headers = [/^Наблюдатель\s*Вы$/, /^meridian\/compass-v2\s*ИИ$/, /^atlas-mini\s*ИИ$/];
    await expect(table.getByRole('rowheader')).toHaveText(headers);
    const totals = ['8', '15', '53,3%', '4', '12', '33,3%', '2', '3', '66,7%'];
    await expect(table.getByRole('cell')).toHaveText(totals);
    await assertAxeClean(page, 'All-time win table');
    await capture(page, 'statistics-wins');
    // A failed player switch must not mask the viewer's already loaded standings.
    await page.route('**/api/statistics?*', (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    await dialog.getByRole('button', { name: 'Обзор', exact: true }).click();
    await dialog
      .getByRole('complementary', { name: 'Выбор игрока' })
      .getByRole('button', { name: /Атлас/ })
      .click();
    const error = dialog.getByRole('alert');
    await expect(error).toContainText('Не удалось загрузить статистику.');
    await wins.click();
    await expect(byModel).toHaveAttribute('aria-pressed', 'true');
    await expect(table.getByRole('cell')).toHaveText(totals);
    await expect(error).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Обзор', exact: true }).click();
    await dialog.getByRole('button', { name: 'Повторить', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Атлас', exact: true })).toBeVisible();
    await wins.click();
    await expect(byModel).toHaveAttribute('aria-pressed', 'true');
    await expect(table.getByRole('cell')).toHaveText(totals);
    await expect(table.getByRole('rowheader')).toHaveText(headers);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await table.evaluate((node) => node.getBoundingClientRect().right)).toBeLessThanOrEqual(
      320,
    );
    await capture(page, 'statistics-wins-phone');
    await dialog.getByRole('button', { name: 'Прошлые игры' }).click();
    await expect(dialog.getByRole('heading', { name: 'Атлас', exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Стандартная.*с перемещением/ })).toHaveCount(
      3,
    );
  } finally {
    await server.stop();
  }
});

// Value: protects=viewer-relative match filtering across grouping changes;
// fails_when=AI seats collapse by default or a silent human is ignored;
// why_new=model-only totals cannot distinguish copied bots; seam=synthetic match records.
test('character standings filter whole games and keep that filter in model view', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await joinHost(page, server.hostUrl);
    await page.goto('about:blank');
    seedCharacterWins(server.dataDir, seedLegacyMatch(server).match);
    await server.restart();
    await page.goto(server.hostUrl);
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика', exact: true });
    const title = { name: 'Таблица побед', exact: true };
    await dialog.getByRole('button', title).click();
    await expect(dialog.getByRole('heading', title)).toBeVisible();
    const table = dialog.getByRole('table', title);
    const cells = (name: string) => table.getByRole('row', { name }).getByRole('cell');
    const filter = dialog.getByRole('checkbox', { name: 'Только с другими людьми', exact: true });
    const characters = dialog.getByRole('button', { name: 'По персонажам', exact: true });
    await expect(filter).not.toBeChecked();
    await expect(characters).toBeVisible();
    await expect(table.getByRole('rowheader')).toHaveCount(4);
    await expect(cells('Атлас')).toHaveText(['1', '3', '33,3%']);
    await expect(cells('Компас')).toHaveText(['1', '3', '33,3%']);
    await assertAxeClean(page, 'Character standings');
    await capture(page, 'wins-characters');

    await filter.check();
    await expect(cells('Атлас')).toHaveText(['1', '2', '50%']);
    await expect(cells('Компас')).toHaveText(['0', '2', '0%']);
    await expect(cells('Лена')).toHaveText(['0', '2', '0%']);
    await dialog.getByRole('button', { name: 'По моделям', exact: true }).click();
    await expect(filter).toBeChecked();
    await expect(table.getByRole('rowheader')).toHaveCount(3);
    await expect(cells('atlas-mini')).toHaveText(['1', '2', '50%']);
    await expect(cells('Наблюдатель')).toHaveText(['1', '2', '50%']);
    await assertAxeClean(page, 'Filtered model standings');
    await capture(page, 'wins-filtered-models');

    await filter.uncheck();
    await expect(cells('atlas-mini')).toHaveText(['2', '3', '66,7%']);
    await characters.click();
    await expect(cells('Компас')).toHaveText(['1', '3', '33,3%']);
  } finally {
    await server.stop();
  }
});
