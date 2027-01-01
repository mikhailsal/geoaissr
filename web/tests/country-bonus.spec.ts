import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { haversineDistanceKm } from '../../shared/score';
import {
  MATCH_RECORD_VERSION,
  profilesFileSchema,
  type MatchRecord,
} from '../../shared/storage-schemas';
import { startIsolatedFakeServer, type StartedFakeApp } from './helpers';
import { capture } from './results-screens';

const capped = 'Страна угадана, но достигнут лимит очков для бонуса.';
const rounded = 'Страна угадана, но бонус не добавил очков';

function bonusRounds() {
  const france = { lat: 47, lng: 2 };
  const guiana = { lat: 5.49, lng: -54.03 };
  const reunion = { lat: -20.88, lng: 55.45 };
  const guesses = [
    // The first pin scores exactly 4,500 before the multiplier.
    { target: france, lat: 48.4134, lng: 2, distanceKm: 157.17, roundScore: 4500 },
    {
      target: { lat: -33.45, lng: -70.667 },
      lat: 50,
      lng: 16.02,
      distanceKm: 12569,
      roundScore: 1,
    },
    // In round three the grown base of 4,499 is 4,960; the grown cap is 4,961.
    { target: france, lat: 48.4164, lng: 2, distanceKm: 157.5, roundScore: 4961 },
    // French Guiana to Réunion: a one-point hit still worth one after multiplication.
    {
      target: guiana,
      ...reunion,
      distanceKm: haversineDistanceKm(guiana, reunion),
      roundScore: 1,
    },
  ];
  return guesses.map(({ target, ...pin }, index) => ({
    roundNumber: index + 1,
    countryId: index === 1 ? 'CHL' : 'FRA',
    countryName: index === 1 ? 'Chile' : 'France',
    targetLat: target.lat,
    targetLng: target.lng,
    humanWaitMs: null,
    bots: [],
    answers: [
      {
        id: 'host',
        ...pin,
        correctCountry: index !== 1,
        countryBonusPoints: index === 2 ? 1 : 0,
        growthPoints: index === 2 ? 461 : undefined,
      },
    ],
  }));
}

function seedMatch(dataDir: string) {
  const raw: unknown = JSON.parse(readFileSync(path.join(dataDir, 'profiles.json'), 'utf8'));
  const host = profilesFileSchema.parse(raw).profiles[0];
  if (!host) throw new Error('The archive host did not register');
  const rounds = bonusRounds();
  const match: MatchRecord = {
    version: MATCH_RECORD_VERSION,
    matchId: 'country-bonus',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: new Date().toISOString(),
    map: 'standard',
    region: 'world',
    moveEnabled: true,
    countryBonus: { countryBonusEnabled: true, countryMultiplier: 1.2, countryScoreCap: 4500 },
    roundGrowth: { roundGrowthEnabled: true, roundGrowthStartRound: 2, roundGrowthPercent: 5 },
    plannedRounds: rounds.length,
    playedRounds: rounds.length,
    rounds,
    participants: [
      {
        id: 'host',
        profileId: host.profileId,
        name: host.nick,
        color: host.color,
        isAi: false,
        rank: 1,
        answeredRounds: rounds.length,
        totalScore: 9463,
        totalDistanceKm: rounds.reduce((sum, r) => sum + (r.answers[0]?.distanceKm ?? 0), 0),
      },
    ],
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
  };
  writeFileSync(path.join(dataDir, 'matches.jsonl'), JSON.stringify(match) + '\n');
}

async function openArchive(page: Page, server: StartedFakeApp) {
  await page.goto(server.hostUrl);
  await page.getByLabel('Ваше имя').fill('Нина');
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  const statsButton = page.getByRole('button', { name: 'Статистика', exact: true });
  await expect(statsButton).toBeVisible();
  seedMatch(server.dataDir);
  await server.restart();
  await page.goto(server.hostUrl);
  await statsButton.click();
  const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
  await stats.getByRole('button', { name: 'Прошлые игры' }).click();
  await stats
    .getByRole('complementary', { name: 'Выбор партии' })
    .getByRole('button', { name: /Стандартная/ })
    .click();
  return stats;
}

async function expectChileMiss(row: Locator) {
  await expect(row.locator('.earned')).toHaveText(/За раунд\s*\+1$/);
  await expect(row.locator('.total')).toHaveText(/Счёт после раунда\s*4\s?501$/);
  await expect(row.locator('.bonus, .bonus-zero, [title*="стран"], [title*="Стран"]')).toHaveCount(
    0,
  );
  await expect(row).not.toContainText(/\+0|за страну|Страна угадана/i);
}

async function expectZero(row: Locator, reason: string) {
  const badge = row.locator('.bonus-zero');
  await expect(badge).toHaveAttribute('title', reason);
  await expect(badge.locator('.sr-only').first()).toHaveText(reason);
  await expect(badge.getByText('+0 за страну', { exact: true })).toBeVisible();
}

async function expectGrownHit(row: Locator) {
  await expect(row.locator('.earned')).toHaveText(/За раунд\s*\+4\s?961$/);
  await expect(row.locator('.bonus')).toContainText('+1 за страну');
}

test('past games distinguish a Chile miss, capped hit, grown award and rounded hit', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.setViewportSize({ width: 1580, height: 1050 });
    const stats = await openArchive(page, server);
    const matrix = stats.getByRole('region', { name: 'Очки по раундам' });
    const cells = matrix.getByRole('row').filter({ hasText: 'Нина' }).getByRole('cell');
    const chile = matrix.getByRole('button', { name: /Открыть разбор.*Чили.*Р2/ });
    await expect(chile.locator('[data-country-flag]')).toBeVisible();
    await expect(cells.nth(1).locator('.earned')).toHaveText(/За раунд\s*\+4\s?500$/);
    await expectZero(cells.nth(1), capped);
    await expectChileMiss(cells.nth(2));
    await expectGrownHit(cells.nth(3));
    await expectZero(cells.nth(4), rounded);
    await matrix.scrollIntoViewIfNeeded();
    await capture(page, 'country-bonus-matrix');

    await chile.click();
    const replay = stats.getByRole('region', { name: 'Разбор партии' });
    const answer = replay.getByRole('button', { name: /Нина.*Игрок/ });
    await expect(
      replay
        .locator('.countries strong')
        .filter({ hasText: 'Чили' })
        .locator('[data-country-flag]'),
    ).toBeVisible();
    await expect(answer).toContainText('12 569 км');
    await expectChileMiss(answer);
    await expect(answer).not.toHaveAccessibleName(/за страну|Страна угадана/i);
    await capture(page, 'country-bonus-chile');

    await replay.getByRole('button', { name: /^Раунд 1/ }).click();
    await expectZero(answer, capped);
    await expect(answer).toHaveAccessibleName(
      /Страна угадана, но достигнут лимит очков для бонуса\./,
    );
    await capture(page, 'country-bonus-cap');
    await replay.getByRole('button', { name: /^Раунд 3/ }).click();
    await expectGrownHit(answer);
    await replay.getByRole('button', { name: /^Раунд 4/ }).click();
    await expectZero(answer, rounded);
    await expect(answer).toHaveAccessibleName(/Страна угадана, но бонус не добавил очков/);
  } finally {
    await server.stop();
  }
});
