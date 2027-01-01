import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { enroll, roomAccountPassword as password, startRooms } from './account-rooms-helpers';
import { openOwnProfile } from './lobby-navigation';

async function createRoomAndInvite(page: Page, origin: string) {
  const created = await page.request.post(`${origin}/api/rooms/create`, {
    headers: { origin },
    data: { name: 'Атлас' },
  });
  await expect(created).toBeOK();
  const { roomId } = (await created.json()) as { roomId: string };
  const invitation = await page.request.post(`${origin}/api/account/invite`, {
    headers: { origin },
    data: {},
  });
  await expect(invitation).toBeOK();
  const { token } = (await invitation.json()) as { token: string };
  return { roomId, token };
}

test('a lobby language reload cannot reserve a seat for a replacement cookie', async ({
  page,
  context,
}) => {
  const app = await startRooms();
  try {
    const { origin } = new URL(app.url);
    await enroll(page, app.url, 'alice');
    const { roomId, token } = await createRoomAndInvite(page, origin);
    const link = `${origin}/?room=${encodeURIComponent(roomId)}`;
    await page.goto(link);
    await openOwnProfile(page);
    await page.evaluate(() => {
      history.replaceState({ unrelated: 'keep' }, '');
    });
    const joins: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/rooms/join') joins.push(request.url());
    });
    // Replace the shared cookie between the picker change and the reloaded document's /me.
    await page.route(
      link,
      async (route) => {
        const replacement = await context.request.post(`${origin}/api/account/enroll`, {
          headers: { origin },
          data: {
            invite: token,
            login: 'boris',
            password,
            diagnosticsAccepted: true,
          },
        });
        await expect(replacement).toBeOK();
        await route.continue();
      },
      { times: 1 },
    );
    await page.getByRole('combobox', { name: 'Язык интерфейса', exact: true }).selectOption('en');
    await expect(page.getByRole('button', { name: /^Account ·/ })).toHaveAccessibleName(/@boris/);
    await expect(page).toHaveURL(`${origin}/`);
    expect(await page.evaluate(() => history.state as unknown)).toEqual({ unrelated: 'keep' });
    expect(joins).toEqual([]);
    const rooms = await page.request.get(`${origin}/api/rooms`);
    await expect(rooms).toBeOK();
    expect(await rooms.json()).toMatchObject({
      activeRoomId: null,
      rooms: [{ id: roomId, players: 1 }],
    });
  } finally {
    await app.stop();
  }
});

test('a delayed room restore cannot reserve a seat for a replacement cookie without Web Locks', async ({
  page,
  context,
}) => {
  const app = await startRooms();
  const other = await context.newPage();
  try {
    const { origin } = new URL(app.url);
    await enroll(page, app.url, 'alice');
    const { roomId, token } = await createRoomAndInvite(page, origin);
    const me = await page.request.get(`${origin}/api/account/me`);
    const { account } = (await me.json()) as { account: { profileId: string } };

    // Restore the history entry left by a pending link after Alice accepted elsewhere.
    await page.evaluate(
      ({ profileId, roomId }) => {
        history.replaceState({ pendingRoomProfile: profileId }, '', `/?room=${roomId}`);
      },
      { profileId: account.profileId, roomId },
    );
    await page.addInitScript(() => {
      Reflect.deleteProperty(Navigator.prototype, 'locks');
    });
    // Not `times: 1`: it turns interception off as the join leaves, and Playwright can miss it.
    let switched = false;
    await page.route('**/api/account/me', async (route) => {
      if (switched) {
        await route.continue();
        return;
      }
      switched = true;
      const response = await route.fetch();
      await enroll(other, `${origin}/#invite=${encodeURIComponent(token)}`, 'boris');
      await route.fulfill({ response });
    });
    const sockets: string[] = [];
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname === '/ws') sockets.push(socket.url());
    });
    const joined = page.waitForResponse('**/api/rooms/join');
    await page.reload();
    const result = await joined;
    expect(result.request().postDataJSON()).toMatchObject({
      roomId,
      expectedProfileId: account.profileId,
    });
    expect(result.status()).toBe(412);
    await expect(page).toHaveURL(`${origin}/`);
    await expect(page.getByRole('button', { name: /^Аккаунт ·/ })).toHaveAccessibleName(/boris/);
    expect(await page.evaluate(() => 'locks' in navigator)).toBe(false);
    const rooms = await page.request.get(`${origin}/api/rooms`);
    expect(await rooms.json()).toMatchObject({
      activeRoomId: null,
      rooms: [{ id: roomId, players: 1 }],
    });
    expect(sockets).toEqual([]);
  } finally {
    await other.close();
    await app.stop();
  }
});
