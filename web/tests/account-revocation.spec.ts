import { expect, type Page } from '@playwright/test';
import { test, ruPage } from './russian-ui';
import { openLobbyDialog } from './lobby-navigation';
import { enroll, startRooms } from './account-rooms-helpers';

async function openRoom(page: Page, name: string) {
  await page.getByLabel('Название комнаты').fill(name);
  await page.getByRole('button', { name: 'Создать комнату' }).click();
  await expect(page.getByRole('button', { name: 'Начать', exact: true })).toBeVisible();
}
async function invite(owner: Page, guest: Page, login: string) {
  const invitation = owner.waitForResponse(
    (r) => r.url().endsWith('/api/account/invite') && r.ok(),
  );
  await owner.getByRole('button', { name: 'Пригласить игрока' }).click();
  const { token } = (await (await invitation).json()) as { token: string };
  const link = owner.getByLabel('Одноразовая ссылка');
  await expect
    .poll(
      async () =>
        new URLSearchParams(new URL(await link.inputValue()).hash.slice(1)).get('invite') === token,
    )
    .toBe(true);
  await enroll(guest, await link.inputValue(), login);
  await owner.keyboard.press('Escape');
}

// /ship: Value: protects=revocation disconnects the affected host and guest while a peer host can still play;
// fails_when=revocation removes only the listing or tears down all rooms;
// why_new=the account API test observes only its callback; seam=none; no_claim=real map or bot services.
test('revoking hosting closes both live seats in that room but not the neighbouring game', async ({
  page,
  browser,
}) => {
  const server = await startRooms();
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  const admin = await page.context().newPage();
  try {
    await enroll(page, server.url, 'owner');
    await invite(page, host, 'boris');
    await invite(page, guest, 'guest');
    await admin.goto(new URL('/', server.url).href);
    await admin.getByRole('button', { name: /^Аккаунт ·/ }).click();
    await admin.getByText('Управление игроками', { exact: true }).click();
    const player = admin.getByRole('article').filter({ hasText: 'boris · boris' });
    await player.getByRole('button', { name: 'Дать права хоста' }).click();
    await expect(player.getByRole('button', { name: 'Отозвать права хоста' })).toBeVisible();
    await host.reload();
    const hostSocket = host.waitForEvent('websocket');
    await openRoom(host, 'Север');
    const guestSocket = guest.waitForEvent('websocket');
    await guest.goto(host.url());
    await openLobbyDialog(guest, 'Комната');
    await expect(guest.getByRole('button', { name: 'Покинуть комнату' })).toBeVisible();
    await openRoom(page, 'Юг');
    const disconnected = Promise.all([
      (await hostSocket).waitForEvent('close'),
      (await guestSocket).waitForEvent('close'),
    ]);
    const acknowledged = [host, guest].map((seat) =>
      seat.waitForResponse((r) => r.url().endsWith('/api/rooms/ack-revocation') && r.ok()),
    );
    admin.once('dialog', (d) => {
      void d.accept();
    });
    await player.getByRole('button', { name: 'Отозвать права хоста' }).click();
    await disconnected;
    await admin.keyboard.press('Escape');
    const notice = 'Комната «Север» закрыта: у ведущего отозваны права хоста.';
    for (const seat of [host, guest]) {
      await seat.bringToFront();
      await expect(seat.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
      await expect(seat.getByRole('heading', { name: 'Север', exact: true })).toHaveCount(0);
      await expect(seat.getByRole('link', { name: 'Вернуться в комнату' })).toHaveCount(0);
      await expect(seat.getByRole('button', { name: 'Создать комнату' })).toHaveCount(0);
      await expect(seat.getByRole('status').filter({ hasText: notice })).toBeVisible();
    }
    await Promise.all(acknowledged);
    await guest.reload();
    await expect(guest.getByRole('heading', { name: 'Комнаты', exact: true })).toBeVisible();
    await expect(guest.getByText(notice)).toHaveCount(0);
    await page.bringToFront();
    await page.getByRole('button', { name: 'Начать', exact: true }).click();
    const south = admin
      .getByRole('article')
      .filter({ has: admin.getByRole('heading', { name: 'Юг' }) });
    await admin.bringToFront();
    await expect(south).toContainText(/Подготовка|Идёт раунд|Итоги раунда/);
    await expect(admin.getByText(notice)).toHaveCount(0);
  } finally {
    await Promise.all([admin.close(), host.close(), guest.close()]);
    await server.stop();
  }
});
