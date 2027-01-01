import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import {
  encodeStatisticsViewer,
  statisticsViewerHeader,
  type StatisticsOverview,
} from '../../shared/statistics';
import {
  currentPassword,
  joinOwnerRoom,
  legacy,
  oldPassword,
  recoveredFixture,
  signIn,
} from './storage-recovery-helpers';

async function stats(page: Page, url: string) {
  const response = await page.request.get(
    `${new URL(url).origin}/api/statistics?player=self&offset=0`,
    { headers: { [statisticsViewerHeader]: encodeStatisticsViewer(legacy.profileId) } },
  );
  await expect(response).toBeOK();
  const history = (await response.json()) as StatisticsOverview;
  expect(history.filter).toBe('completed');
  return history;
}

// Value: protects=the restored player ID and both historical results; fails_when=restore breaks profile-to-match joins; no_claim=real player data or a cross-build migration.
test('a returning legacy player retains identity and historical results after recovery', async ({
  page,
  browser,
}) => {
  const player = await ruPage(browser);
  const fixture = await recoveredFixture(page, player);
  try {
    await signIn(player, fixture.url, currentPassword);
    await expect(player.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    const me = await player.request.get(`${new URL(fixture.url).origin}/api/account/me`);
    expect(await me.json()).toMatchObject({
      account: { profileId: legacy.profileId, nick: legacy.nick },
    });
    await joinOwnerRoom(page, player, fixture.url);
    await player.getByRole('button', { name: 'Статистика', exact: true }).click();
    await expect(player.getByRole('region', { name: 'Сводка' })).toContainText('Все партии: 2');
    const history = await stats(player, fixture.url);
    expect(history.selectedPlayer).toMatchObject({ id: 'self', name: legacy.nick, games: 2 });
    expect(history.matches.map((match) => match.id).sort()).toEqual(fixture.matchIds);
    expect(history.matches.map((match) => match.score).sort((a, b) => a - b)).toEqual([321, 456]);
  } finally {
    await fixture.dispose();
    await player.close();
  }
});

// Value: protects=current credentials and retired legacy code after restore; fails_when=old credentials become usable or the current password is lost; no_claim=password-manager behavior.
test('restored claimed account accepts only its current password', async ({ page, browser }) => {
  const player = await ruPage(browser);
  const fixture = await recoveredFixture(page, player);
  try {
    const origin = new URL(fixture.url).origin;
    const retired = await player.request.post(`${origin}/api/account/enroll`, {
      headers: { origin },
      data: {
        login: 'another',
        password: currentPassword,
        code: legacy.profileToken,
        diagnosticsAccepted: true,
      },
    });
    expect(retired.ok()).toBe(false);
    expect(retired.status()).toBe(400);
    await signIn(player, fixture.url, oldPassword);
    await expect(player.getByRole('alert')).toBeVisible();
    await expect(player.getByRole('heading', { name: 'Комнаты', exact: true })).toHaveCount(0);
    await player.getByLabel('Пароль', { exact: true }).fill(currentPassword);
    await player.getByRole('button', { name: 'Войти', exact: true }).click();
    await expect(player.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    const me = await player.request.get(`${origin}/api/account/me`);
    expect(await me.json()).toMatchObject({ account: { profileId: legacy.profileId } });
  } finally {
    await fixture.dispose();
    await player.close();
  }
});

// Value: protects=revoked hosting and updated totals together across restore; fails_when=the grant returns or history is stale; no_claim=authorization on an unverified stale snapshot.
test('a revoked host sees updated totals but cannot create a room after recovery', async ({
  page,
  browser,
}) => {
  const player = await ruPage(browser);
  const fixture = await recoveredFixture(page, player);
  try {
    await signIn(player, fixture.url, currentPassword);
    await expect(player.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Создать комнату' })).toHaveCount(0);
    const origin = new URL(fixture.url).origin;
    const me = await player.request.get(`${origin}/api/account/me`);
    expect(await me.json()).toMatchObject({
      account: { profileId: legacy.profileId, canHost: false },
    });
    const denied = await player.request.post(`${origin}/api/rooms/create`, {
      headers: { origin },
      data: { name: 'Forbidden' },
    });
    expect(denied.status()).toBe(403);
    await joinOwnerRoom(page, player, fixture.url);
    await player.getByRole('button', { name: 'Статистика', exact: true }).click();
    await expect(player.getByRole('region', { name: 'Сводка' })).toContainText('Все партии: 2');
    const history = await stats(player, fixture.url);
    expect(history.selectedPlayer.games).toBe(2);
    expect(history.matches.map((match) => match.id).sort()).toEqual(fixture.matchIds);
  } finally {
    await fixture.dispose();
    await player.close();
  }
});
