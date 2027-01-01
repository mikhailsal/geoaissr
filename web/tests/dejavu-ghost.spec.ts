import { expect, type Locator, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import type { ClientViewState, ServerMessage } from '../../shared/protocol';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas';
import { roundMapReady, startIsolatedFakeServer } from './helpers';
import { closeLobbyDialog, openLobbyDialog, readyInLobby } from './lobby-navigation';
import { showFinal } from './results-fixture';
import { capture } from './results-screens';
import { clickAnswerMarker } from './statistics-map';

// Real server, lobby, archive reader and replay. Only the prior games and the browsers'
// matching legacy profiles are seeded; socket observation never changes a frame.
const host = {
  nick: 'Оля',
  color: 'p-1',
  profileId: 'a676dfca-4d53-4b64-83c4-aaf373546aa9',
} as const;
const friend = {
  nick: 'Роман',
  color: 'p-2',
  profileId: '6af06782-9af2-49bb-8182-11a52d45d4ed',
} as const;
const guest = {
  nick: 'Анна',
  color: 'p-3',
  profileId: 'ed40e550-9ea5-4449-b82d-9f3417a1199e',
} as const;
type Profile = typeof host | typeof guest | typeof friend;
type Past = { profile: Profile; time: number | 'unknown' | 'automatic' };

function archive(mode: 'moving' | 'stationary', players: Past[]): MatchRecord {
  const moving = mode === 'moving';
  const participants = players.map(({ profile }, i) => ({
    id: `archived-${i}`,
    profileId: profile.profileId,
    name: profile.nick,
    color: profile.color,
    isAi: false,
    rank: i + 1,
    answeredRounds: 1,
    totalDistanceKm: 100,
    totalScore: 100,
  }));
  const attempts = players.map(({ profile, time }, i) => {
    const exposure = {
      id: `archived-${i}`,
      profileId: profile.profileId,
      exposedAtMs: 1000,
      clockShortened: false,
    };
    return time === 'automatic'
      ? { ...exposure, outcome: 'unconfirmed' as const, atTimeout: true }
      : {
          ...exposure,
          outcome: 'confirmed' as const,
          elapsedMs: time === 'unknown' ? undefined : time,
        };
  });
  return {
    version: MATCH_RECORD_VERSION,
    matchId: `private-source-${mode}`,
    map: 'standard',
    region: 'world',
    startedAt: new Date(0).toISOString(),
    endedAt: new Date(62000).toISOString(),
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: moving,
    participants,
    humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        humanWaitMs: null,
        bots: [],
        countryId: moving ? 'RUS' : 'FRA',
        countryName: moving ? 'Russia' : 'France',
        targetLat: moving ? 55.7558 : 48.8566,
        targetLng: moving ? 37.6173 : 2.3522,
        fakeSceneIndex: moving ? 0 : 1,
        privateOpening: {
          panoId: moving ? 'fake-moscow' : 'fake-paris',
          heading: 0,
          pitch: 0,
          horizontalFov: 90,
          camera: { mode },
          roundDurationSec: 60,
          attempts,
        },
        answers: participants.map(({ id }, i) => {
          const pin = { lat: 54.123456, lng: 36 + i };
          return {
            id,
            ...pin,
            distanceKm: 100,
            roundScore: 100,
            privateGuessTrail: [{ lat: 12.345678, lng: 12 }, pin],
          };
        }),
      },
    ],
  };
}

function observe(page: Page) {
  const views: ClientViewState[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(payload.toString()) as ServerMessage;
      if (message.type === 'state') views.push(message.view);
    });
  });
  return views;
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}

async function join(page: Page, url: string, profile: Profile) {
  await page.addInitScript((value) => {
    const key = `geoaissr:profile:${location.origin}`;
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
  }, profile);
  await page.goto(url);
  await expect(page.getByLabel('Ваше имя')).toHaveValue(profile.nick);
  await page.getByTestId('diagnostics-consent').check();
  await button(page, 'Войти').click();
  await button(page, 'Понятно').click();
}

async function ghostSettings(page: Page) {
  const settings = await openLobbyDialog(page, 'Настройки партии');
  await settings.getByTestId('map-select').selectOption({ label: 'Призрачное дежавю' });
  await expect(settings.getByTestId('ghost-unranked')).toContainText('Без рейтинга');
  await expect(settings.getByRole('list', { name: 'Почему нельзя начать' })).toContainText(
    'Добавьте призрака',
  );
  await settings.getByTestId('ghost-add').click();
  return settings;
}

async function enablePush(settings: Locator) {
  await settings.getByText('Дополнительные правила', { exact: true }).click();
  await settings.getByRole('checkbox', { name: 'Пуш: сократить время после ответа' }).check();
  await expect(settings.getByRole('spinbutton', { name: 'Оставить после пуша (с)' })).toHaveValue(
    '15',
  );
}

async function add(settings: Locator, label: string) {
  const choice = settings.getByRole('button', { name: `${label} · Панорам: 1`, exact: true });
  await choice.click();
  await expect(choice).toHaveCount(0);
  await expect(settings.getByTestId('dejavu-count')).toHaveText('Общих панорам: 1');
}

async function answer(page: Page) {
  await roundMapReady(page);
  await page
    .getByTestId('fake-guess-map')
    .locator('canvas')
    .click({ position: { x: 140, y: 80 } });
  await button(page, 'Угадать').click();
}

async function expectCut(page: Page, views: ClientViewState[]) {
  const initial = views.find((v) => v.active)?.active;
  const cut = views.find((v) => v.active?.ghostPushAt !== undefined)?.active;
  expect(initial?.playingHumanCount).toBe(1);
  if (!initial || !cut) throw new Error('Expected both server deadlines');
  expect(cut.ghostPushAt).toBe(initial.endsAt - 60000 + 1253);
  expect(cut.endsAt).toBe(initial.endsAt - 60000 + 1253 + 15000);
  await expect(page.getByTestId('ghost-answer')).toHaveCount(0);
  await expect(page.getByTestId('ghost-marker')).toHaveCount(0);
  const active = JSON.stringify(views.filter((v) => v.active));
  expect(active).not.toMatch(/54\.123456|12\.345678|private-source-|"elapsedMs":|"ghost":/);
}

// The archived Moscow guess projects under the star at the fitted scale. Its displaced
// button must select the accepted ghost (not the live namesake or the missed ghost).
async function selectOverlappingGhost(scope: Page | Locator, answer: Locator) {
  const pin = scope.getByTestId('ghost-marker');
  await expect(pin).toHaveAccessibleName(`Призрак · ${host.nick}`);
  const leader = scope.getByTestId('ghost-leader');
  await expect(leader).toHaveCount(1);
  expect(await leader.evaluate((line: SVGLineElement) => line.getTotalLength())).toBeGreaterThan(
    28,
  );
  await expect(answer).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(answer).toHaveAttribute('aria-pressed', 'true');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
}

async function expectTargetClickable(page: Page) {
  const panorama = 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=55.7558,37.6173';
  await page.context().route(panorama, (route) => route.fulfill({ body: 'Panorama' }));
  const canvas = page.getByTestId('offline-results-map').locator('canvas');
  const [popup] = await Promise.all([page.waitForEvent('popup'), clickAnswerMarker(canvas)]);
  await expect(popup).toHaveURL(panorama);
  await popup.close();
}

async function expectReplay(scope: Page | Locator) {
  await expect(scope.getByTestId('ghost-unranked')).toContainText('Без рейтинга');
  const replay = scope.getByRole('region', { name: 'Разбор партии' });
  const ghosts = replay
    .locator('button.answer')
    .filter({ has: replay.page().getByTestId('ghost-badge') });
  await expect(ghosts).toHaveCount(2);
  const hit = ghosts.filter({ hasText: host.nick });
  await expect(hit).toBeEnabled();
  await expect(hit.getByTestId('ghost-answer')).toHaveText('С движением · ответ на 2-й секунде');
  const miss = ghosts.filter({ hasText: friend.nick });
  await expect(miss).toBeDisabled();
  await expect(miss.getByTestId('ghost-answer')).toHaveText('Не успел');
  await expect(replay.getByTestId('previous-answer')).toHaveCount(0);
  await expect(replay.getByTestId('previous-marker')).toHaveCount(0);
  // Keep the two Moscow coordinates overlapping even in the widest replay layout.
  await replay.getByRole('button', { name: 'Отдалить карту' }).click();
  await selectOverlappingGhost(replay, hit);
}

// protects=own and offline seats, shared timer, missed pin and persisted unranked replay;
// fails_when=a ghost blocks readiness, the cutoff rounds to seconds, or replay restores a miss;
// no_claim=seeded fake panoramas, not provider availability.
test('a self-ghost cuts the clock; the offline late pin stays absent through history', async ({
  page,
}) => {
  const source = archive('moving', [
    { profile: host, time: 1253 },
    { profile: friend, time: 57321 },
  ]);
  const app = await startIsolatedFakeServer({
    initialMatches: [source],
    rounds: 1,
    shortRoundIntro: true,
  });
  try {
    const views = observe(page);
    await join(page, app.hostUrl, host);
    const settings = await ghostSettings(page);
    await enablePush(settings);
    await add(settings, 'Мой призрак');
    await add(settings, friend.nick);
    await expect(settings.getByTestId('ghost-seat')).toHaveCount(2);
    await closeLobbyDialog(settings);
    const seats = page.getByTestId('ghost-performer');
    await expect(seats.getByTestId('ghost-badge')).toHaveText(['Призрак', 'Призрак']);
    await expect(seats.locator('.figure.ghost')).toHaveCount(2);
    await button(page, 'Начать').click();
    await roundMapReady(page);
    await expect(page.getByTestId('ghost-push')).toHaveText('Призрак торопит вас!');
    await expect(page.locator('.timer-pill .digits')).toHaveText(/^0:(?:1[0-5]|0[1-9])$/);
    await expectCut(page, views);
    await answer(page);
    const answers = page.getByTestId('ghost-answer');
    await expect(answers.filter({ hasText: 'Не успел' })).toBeVisible();
    await expect(answers.filter({ hasText: 'С движением · ответ на 2-й секунде' })).toBeVisible();
    const rows = views.find((v) => v.results)?.results?.entries;
    expect(rows?.find((r) => r.isGhost && r.name === host.nick)).toMatchObject({
      lat: 54.123456,
      lng: 36,
    });
    expect(rows?.find((r) => r.isGhost && r.name === friend.nick)).toMatchObject({
      lat: null,
      lng: null,
      distanceKm: null,
      roundScore: 0,
    });
    await expect(page.getByTestId('previous-answer')).toHaveCount(0);
    await expect(page.getByTestId('ghost-marker')).toBeVisible();
    await capture(page, 'dejavu-ghost-results');
    const ghostRow = page
      .getByRole('row')
      .filter({ has: answers.filter({ hasText: 'ответ на 2-й секунде' }) });
    await selectOverlappingGhost(
      page,
      ghostRow.getByRole('button', { name: host.nick, exact: true }),
    );
    await expectTargetClickable(page);
    await page.getByRole('tab', { name: 'Рейтинг за игру' }).click();
    await expect(page.getByTestId('match-standings-table').getByTestId('ghost-badge')).toHaveCount(
      2,
    );
    await button(page, 'К итогам').click();
    await expectReplay(page);
    await button(page, 'В лобби').click();
    await button(page, 'Статистика').click();
    const stats = page.getByRole('dialog', { name: 'Статистика', exact: true });
    await stats.getByRole('button', { name: 'Прошлые игры', exact: true }).click();
    await stats.getByRole('button', { name: /Призрачное дежавю/ }).click();
    await expectReplay(stats);
  } finally {
    await app.stop();
  }
});

// protects=guest-only consent and a live push resolving future ghosts without real waits;
// fails_when=the host impersonates a guest, or all-confirmed ignores the shared cutoff.
test('only the guest adds their own past answer and only live players ready up', async ({
  page,
  browser,
}) => {
  const source = archive('moving', [
    { profile: host, time: 1253 },
    { profile: friend, time: 12500 },
    { profile: guest, time: 57321 },
  ]);
  const app = await startIsolatedFakeServer({
    initialMatches: [source],
    rounds: 1,
    shortRoundIntro: true,
  });
  const other = await ruPage(browser);
  try {
    await join(page, app.hostUrl, host);
    await join(other, app.guestUrl, guest);
    const settings = await ghostSettings(page);
    await enablePush(settings);
    await expect(settings.getByTestId('ghost-choice')).toHaveCount(2);
    await expect(settings.getByTestId('ghost-choice').filter({ hasText: guest.nick })).toHaveCount(
      0,
    );
    await add(settings, friend.nick);
    const theirs = await openLobbyDialog(other, 'Настройки партии');
    await theirs.getByTestId('ghost-add').click();
    await expect(theirs.getByTestId('ghost-choice')).toHaveCount(1);
    await add(theirs, 'Мой призрак');
    const mine = theirs.getByTestId('ghost-seat').filter({ hasText: guest.nick });
    await expect(mine.getByTestId('ghost-remove')).toBeVisible();
    const shared = settings.getByTestId('ghost-seat').filter({ hasText: guest.nick });
    await expect(shared).toBeVisible();
    await expect(shared.getByTestId('ghost-remove')).toHaveCount(0);
    await closeLobbyDialog(theirs);
    await closeLobbyDialog(settings);
    await readyInLobby(page, other);
    await button(page, 'Начать').click();
    await roundMapReady(other);
    await answer(page);
    await expect(other.locator('.timer-pill .digits')).toHaveText(/^0:(?:1[0-5]|0[1-9])$/);
    await expect(other.getByTestId('ghost-push')).toHaveCount(0);
    await answer(other);
    for (const player of [page, other]) {
      const rows = player.getByRole('row');
      await expect(rows.filter({ hasText: friend.nick }).getByTestId('ghost-answer')).toHaveText(
        'С движением · ответ на 13-й секунде',
      );
      await expect(rows.filter({ hasText: guest.nick }).getByTestId('ghost-answer')).toHaveText(
        'Не успел',
      );
    }
    await showFinal(page, other);
    await expect(page.getByTestId('ghost-unranked')).toContainText('Без рейтинга');
  } finally {
    await other.close();
    await app.stop();
  }
});

// protects=mixed camera eligibility and delayed reveal on both the wire and the screen;
// fails_when=an early preview leaks a ghost or legacy time is mislabelled automatic.
test('a mixed block withholds the first ghost and distinguishes unknown timing from timeout', async ({
  page,
}) => {
  const initialMatches = [
    archive('moving', [{ profile: host, time: 'unknown' }]),
    archive('stationary', [{ profile: host, time: 'automatic' }]),
  ];
  const app = await startIsolatedFakeServer({ initialMatches, rounds: 2, shortRoundIntro: true });
  try {
    const views = observe(page);
    await join(page, app.hostUrl, host);
    const settings = await ghostSettings(page);
    await enablePush(settings);
    const legacy = settings.getByTestId('ghost-choice');
    await expect(legacy).toHaveText('Мой призрак · Панорам: 0');
    await expect(legacy).toBeDisabled();
    await settings.getByRole('checkbox', { name: 'Пуш: сократить время после ответа' }).uncheck();
    await add(settings, 'Мой призрак');
    await expect(settings.getByRole('list', { name: 'Почему нельзя начать' })).toContainText(
      'Недостаточно общих панорам',
    );
    await closeLobbyDialog(settings);
    await expect(button(page, 'Начать')).toBeDisabled();
    const mixed = await openLobbyDialog(page, 'Настройки партии');
    await mixed
      .getByRole('group', { name: 'Режим панорамы' })
      .getByRole('checkbox', { name: 'Без движения', exact: true })
      .check();
    await expect(mixed.getByTestId('dejavu-count')).toHaveText('Общих панорам: 2');
    await mixed.getByLabel('Пауза между раундами').selectOption('2');
    await expect(mixed.getByLabel('Раундов в блоке')).toHaveValue('2');
    await closeLobbyDialog(mixed);
    await button(page, 'Начать').click();
    await answer(page);
    await expect(page.getByText('Скоро начнётся следующий раунд')).toBeVisible();
    await expect(page.getByTestId('ghost-answer')).toHaveCount(0);
    await roundMapReady(page);
    const previews = views.filter((v) => v.results?.autoAdvance);
    expect(previews.length).toBeGreaterThan(0);
    for (const { results } of previews) {
      expect(results?.block).toBeUndefined();
      expect(results?.matchStandings).toBeUndefined();
      expect(results?.entries.some((row) => row.isGhost)).toBe(false);
    }
    const beforeReveal = JSON.stringify(views.filter((v) => v.active || v.loading || v.results));
    expect(beforeReveal).not.toMatch(
      /54\.123456|12\.345678|private-source-|"ghost":|"privateOpening":/,
    );
    await answer(page);
    const replay = page.getByRole('region', { name: 'Разбор блока' });
    const rounds = replay.getByRole('group', { name: 'Раунд', exact: true });
    for (const [country, label] of [
      ['Россия', 'С движением · Время неизвестно'],
      ['Франция', 'Без движения · Автозачёт'],
    ] as const) {
      await rounds.getByRole('button', { name: new RegExp(`^Раунд [12] · ${country}$`) }).click();
      await expect(replay.getByTestId('ghost-answer')).toHaveText(label);
      await expect(replay.getByTestId('previous-answer')).toHaveCount(0);
    }
  } finally {
    await app.stop();
  }
});
