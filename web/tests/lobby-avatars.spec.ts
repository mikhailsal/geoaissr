import { closeLobbyDialog, openBotWardrobe, openOwnProfile } from './lobby-navigation';
import { expect, type Browser, type Page } from '@playwright/test';
import { test, ruContext, ruPage } from './russian-ui';
import { assertAxeClean, assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

const hostName = 'Полина';
const guestName = 'Саша';
const botName = 'Клод';

function card(page: Page, name: string) {
  return page.getByRole('article', { name, exact: true });
}

function avatar(page: Page, name: string) {
  return card(page, name).locator('[data-avatar-base]');
}

async function addBot(page: Page): Promise<void> {
  const launcher = page.getByRole('button', { name: 'Список ИИ', exact: true });
  await launcher.click();
  const list = page.getByRole('dialog', { name: 'Список ИИ' });
  await list.getByRole('button', { name: 'Добавить ИИ' }).click();
  await expect(list.getByRole('status')).toHaveText('ИИ добавлен.');
  await closeLobbyDialog(list);
  await expect(launcher).toBeFocused();
}

async function disableRobot(host: Page): Promise<void> {
  await host.getByRole('button', { name: 'Список ИИ', exact: true }).click();
  const toggle = host.getByRole('button', { name: `Участвует: ${botName}`, exact: true });
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
}

async function join(page: Page, url: string, nick: string): Promise<void> {
  await page.goto(url);
  if ((page.viewportSize()?.width ?? 1280) < 900) {
    await page.getByRole('button', { name: 'Всё равно войти', exact: true }).click();
  }
  await page.getByLabel('Ваше имя').fill(nick);
  await page.getByTestId('diagnostics-consent').check();
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(card(page, nick)).toBeVisible();
  const notice = page.getByRole('button', { name: 'Понятно', exact: true });
  if (await notice.isVisible()) await notice.click();
}

async function paintedAvatar(page: Page, name: string): Promise<string> {
  const canvas = avatar(page, name).locator('canvas[data-avatar-renderer]');
  await expect(canvas).toBeVisible({ timeout: 15_000 });
  return canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
}

async function chooseLook(page: Page, name: string, preset: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: `Гардероб: ${name}`, exact: true });
  await dialog.getByRole('button', { name: preset, exact: true }).click();
  await dialog.getByRole('button', { name: 'Сохранить образ', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function profileCode(page: Page): Promise<string> {
  await openOwnProfile(page);
  const code = await page.getByLabel('Код профиля').inputValue();
  await page.keyboard.press('Escape');
  return code;
}

async function verifyFreshLogin(
  browser: Browser,
  baseUrl: string,
  code: string,
  outfit: string,
): Promise<void> {
  const fresh = await ruPage(browser);
  try {
    await fresh.goto(baseUrl);
    await fresh.getByLabel('Код профиля').fill(code);
    await fresh.getByRole('button', { name: 'Войти по коду', exact: true }).click();
    await expect(avatar(fresh, guestName)).toHaveAttribute('data-avatar-outfit', outfit);
  } finally {
    await fresh.close();
  }
}

test('a guest can select an avatar, share it with the room and restore it by profile code', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer();
  const host = await ruPage(browser, { reducedMotion: 'reduce' });
  const guestContext = await ruContext(browser, { viewport: { width: 390, height: 740 } });
  const guest = await guestContext.newPage();
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    const edit = guest.getByRole('button', {
      name: /^Мой персонаж: /u,
      exact: true,
    });
    await expect(
      card(guest, hostName).getByRole('button', { name: /^Мой персонаж: /u }),
    ).toHaveCount(0);
    const original = await paintedAvatar(host, guestName);
    const current = await avatar(host, guestName).getAttribute('data-avatar-outfit');
    const [preset, outfit] =
      current === 'spacesuit' ? ['Неоновый гонщик', 'moto'] : ['Лунный пилот', 'spacesuit'];
    await edit.click();
    await assertNoHorizontalOverflow(guest);
    await assertAxeClean(guest, 'Guest wardrobe');
    await chooseLook(guest, guestName, preset);
    for (const page of [guest, host]) {
      await expect(avatar(page, guestName)).toHaveAttribute('data-avatar-outfit', outfit);
    }
    await expect.poll(() => paintedAvatar(host, guestName)).not.toBe(original);
    const code = await profileCode(guest);
    await guest.close();
    await server.restart();
    await verifyFreshLogin(browser, server.baseUrl, code, outfit);
  } finally {
    await guestContext.close();
    await host.close();
    await server.stop();
  }
});

test('a host outfits the robot and guests see it, including after restart', async ({ browser }) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-base', 'robot');
    await openBotWardrobe(host, botName);
    await chooseLook(host, botName, 'Неоновый гонщик');
    for (const page of [guest, host]) {
      await expect(avatar(page, botName)).toHaveAttribute('data-avatar-outfit', 'moto');
      await expect(avatar(page, botName)).toHaveAttribute('data-avatar-base', 'robot');
    }

    await host.getByLabel('Жесты персонажа').selectOption({ label: `ИИ · ${botName}` });
    await host.getByRole('button', { name: 'Помахать', exact: true }).click();
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-gesture', 'wave');
    await guest.getByRole('button', { name: `Настройки ИИ: ${botName}`, exact: true }).click();
    await expect(guest.getByLabel('Имя бота')).toBeDisabled();
    await guest.keyboard.press('Escape');
    await host.getByRole('button', { name: `Настройки ИИ: ${botName}`, exact: true }).click();
    await host.getByLabel('Имя бота').fill('Пилот');
    await host.getByLabel('Имя бота').press('Enter');
    await host.keyboard.press('Escape');
    await expect(avatar(guest, 'Пилот')).toHaveAttribute('data-avatar-outfit', 'moto');
    await server.restart();
    await host.goto(server.hostUrl);
    await expect(avatar(host, 'Пилот')).toHaveAttribute('data-avatar-outfit', 'moto');
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

test('host and guest can retry their open personal wardrobe after the server restarts', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer();
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  const players = [
    { page: host, name: hostName, preset: 'Лунный пилот', outfit: 'spacesuit' },
    { page: guest, name: guestName, preset: 'Неоновый гонщик', outfit: 'moto' },
  ];
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    for (const { page, preset } of players) {
      await page.getByRole('button', { name: /^Мой персонаж: /u }).click();
      await page.getByRole('dialog').getByRole('button', { name: preset, exact: true }).click();
      await page.context().setOffline(true);
    }
    await server.restart();
    for (const { page } of players) {
      await expect(page.getByText(/Связь потеряна/)).toBeVisible();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Сохранить образ' }).click();
      await expect(dialog.getByRole('alert')).toContainText('Сервер не отвечает');
      await page.context().setOffline(false);
      await expect(page.getByText('Снова на связи', { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Сохранить образ' }).click();
      await expect(dialog).toBeHidden();
    }
    for (const { page } of players) {
      for (const { name, outfit } of players) {
        await expect(avatar(page, name)).toHaveAttribute('data-avatar-outfit', outfit);
      }
    }
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

/** Observe pixels while the room gesture is active, including its first frame transition. */
async function observeGestureFrames(page: Page, name: string, gesture: string) {
  return card(page, name).evaluateHandle((element, kind) => {
    const source = element.querySelector('canvas');
    if (!source) throw new Error('Missing performer canvas');
    const sample = document.createElement('canvas');
    sample.width = 24;
    sample.height = 36;
    const context = sample.getContext('2d');
    if (!context) throw new Error('Missing canvas context');
    context.globalCompositeOperation = 'copy';
    const snapshot = () => {
      context.drawImage(source, 0, 0, sample.width, sample.height);
      return sample.toDataURL();
    };
    const frames = new Set([snapshot()]);
    let frame = 0;
    function sampleFrame() {
      if (element.getAttribute('data-gesture') !== kind) return;
      frames.add(snapshot());
      frame = requestAnimationFrame(sampleFrame);
    }
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      if (element.getAttribute('data-gesture') === kind) sampleFrame();
    });
    observer.observe(element, { attributes: true, attributeFilter: ['data-gesture'] });
    return { frames, observer };
  }, gesture);
}

test('a full turn reaches the other participant and clears after playback', async ({ browser }) => {
  const server = await startIsolatedFakeServer();
  const host = await ruPage(browser);
  const guest = await ruPage(browser, { reducedMotion: 'reduce' });
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    await expect(avatar(host, guestName).locator('canvas[data-avatar-renderer]')).toBeVisible();

    await guest.getByRole('button', { name: 'Помахать', exact: true }).click();
    await expect(avatar(host, guestName)).toHaveAttribute('data-avatar-gesture', 'wave');
    const [normal, reduced] = await Promise.all([
      observeGestureFrames(host, hostName, 'spin'),
      observeGestureFrames(guest, hostName, 'spin'),
    ]);

    await host.getByRole('button', { name: 'Поворот на 360°', exact: true }).click();
    await expect(card(guest, hostName)).toHaveAttribute('data-gesture', 'spin');
    await expect(card(guest, hostName).getByRole('status')).toContainText('Поворот на 360°');
    await expect(card(guest, guestName)).not.toHaveAttribute('data-gesture', 'spin');
    await expect(card(guest, hostName)).not.toHaveAttribute('data-gesture', 'spin');
    for (const [recording, moving] of [
      [normal, true],
      [reduced, false],
    ] as const) {
      const differentFrames = await recording.evaluate(({ frames, observer }) => {
        observer.disconnect();
        return frames.size;
      });
      await recording.dispose();
      if (moving) expect(differentFrames).toBeGreaterThan(2);
      else expect(differentFrames).toBe(2); // Idle plus the single held spin pose.
    }

    await guest.getByRole('button', { name: 'Поворот на 360°', exact: true }).click();
    await expect(avatar(host, guestName)).toHaveAttribute('data-avatar-gesture', 'spin');
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

test('mobile stage paging keeps the right-hand gesture visible and the viewer on stage', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser, { viewport: { width: 390, height: 740 } });
  const extras = await Promise.all(
    ['Марс', 'Вега'].map(async (name) => ({
      page: await ruPage(browser, { reducedMotion: 'reduce' }),
      name,
    })),
  );
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    await Promise.all(extras.map(({ page, name }) => join(page, server.guestUrl, name)));
    await addBot(host);
    await expect(host.getByRole('button', { name: /^Настройки ИИ: /u })).toHaveCount(2);
    await addBot(host);
    await expect(guest.getByRole('article')).toHaveCount(7);
    await expect(guest.getByRole('navigation', { name: 'Страницы сцены' })).toHaveCount(0);
    await addBot(host);
    const pager = guest.getByRole('navigation', { name: 'Страницы сцены' });
    await expect(pager).toBeVisible();
    const hostPager = host.getByRole('navigation', { name: 'Страницы сцены' });
    await expect(hostPager).toContainText('1 / 2');
    await hostPager.getByRole('button', { name: 'Следующие участники' }).click();
    await expect(hostPager).toContainText('2 / 2');
    await hostPager.getByRole('button', { name: 'Предыдущие участники' }).click();
    await expect(guest.getByRole('article')).toHaveCount(7);
    await host.setViewportSize({ width: 320, height: 568 });
    const spinTargets = host.getByRole('button', { name: /^Повернуть на 360°:/u });
    await expect(spinTargets).toHaveCount(7);
    const heights = await spinTargets.evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().height),
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);

    await host.getByLabel('Жесты персонажа').selectOption({ label: `ИИ · ${botName}` });
    await host.getByRole('button', { name: 'Помахать', exact: true }).click();
    const cue = card(guest, botName).getByRole('status');
    await expect(cue).toContainText('Помахать');
    const controls = await pager.boundingBox();
    const badge = await cue.boundingBox();
    if (!controls || !badge) throw new Error('Missing pager or gesture badge');
    const overlap =
      controls.x < badge.x + badge.width &&
      badge.x < controls.x + controls.width &&
      controls.y < badge.y + badge.height &&
      badge.y < controls.y + controls.height;
    expect(overlap, 'The stage pager covers the gesture badge').toBe(false);
    await pager.getByRole('button', { name: 'Следующие участники' }).click();
    await expect(card(guest, guestName)).toBeVisible();
    await expect(card(guest, botName)).toHaveCount(0);
    await expect(guest.getByRole('article')).toHaveCount(2);
    const lastBot = await guest.getByRole('article').last().getAttribute('aria-label');
    if (!lastBot) throw new Error('Missing the last bot on the second page');

    await host.getByLabel('Жесты персонажа').selectOption({ label: lastBot });
    await expect(card(host, lastBot)).toBeVisible();
    await host.getByRole('button', { name: 'Помахать', exact: true }).click();
    await expect(card(guest, lastBot).getByRole('status')).toContainText('Помахать');
    await pager.getByRole('button', { name: 'Предыдущие участники' }).click();
    await expect(card(guest, botName)).toBeVisible();
    const next = pager.getByRole('button', { name: 'Следующие участники' });
    await next.press('Enter');
    await expect(pager.getByRole('button', { name: 'Предыдущие участники' })).toBeFocused();
    await disableRobot(host);
    await expect(pager).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /^Мой персонаж: /u })).toBeFocused();
  } finally {
    await Promise.all(extras.map(({ page }) => page.close()));
    await guest.close();
    await host.close();
    await server.stop();
  }
});

test('bots with the same name have matching slot labels in the gesture picker and on stage', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ rounds: 2 });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    await addBot(host);

    const picker = host.getByLabel('Жесты персонажа');
    const firstBot = picker.getByRole('option').nth(1);
    await expect(firstBot).toHaveText(/^ИИ · .+/);
    const name = (await firstBot.innerText()).replace('ИИ · ', '');
    await addBot(host);
    await addBot(host);

    const slotLabel = (slot: number) => `ИИ №${slot} · ${name}`;
    const labels = [1, 2, 3].map(slotLabel);
    await expect(picker.getByRole('option')).toHaveText(['Мой персонаж', ...labels]);
    for (const label of labels) {
      await expect(card(guest, label)).toContainText(label);
    }
    await picker.selectOption({ label: slotLabel(2) });
    await host.getByRole('button', { name: 'Помахать', exact: true }).click();
    await expect(card(guest, slotLabel(2))).toHaveAttribute('data-gesture', 'wave');
    await expect(card(guest, slotLabel(1))).not.toHaveAttribute('data-gesture', 'wave');
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

test('clicking a stage avatar turns the same person or bot for both players', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    const turn = (page: Page, name: string) =>
      card(page, name).getByRole('button', { name: `Повернуть на 360°: ${name}`, exact: true });
    await turn(guest, hostName).click();
    await expect(avatar(guest, hostName)).toHaveAttribute('data-avatar-gesture', 'spin');
    await expect(avatar(host, hostName)).toHaveAttribute('data-avatar-gesture', 'spin');
    await turn(guest, guestName).press('Enter');
    await expect(avatar(host, guestName)).toHaveAttribute('data-avatar-gesture', 'spin');
    await turn(guest, botName).click();
    await expect(avatar(host, botName)).toHaveAttribute('data-avatar-gesture', 'spin');
    await turn(guest, botName).press('Tab');
    await expect(guest.getByRole('button', { name: `Настройки ИИ: ${botName}` })).toBeFocused();
    await disableRobot(host);
    await expect(card(guest, botName)).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /^Мой персонаж: /u })).toBeFocused();
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

test('a host can change the robot and return to the same stage button', async ({ browser }) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    const edit = card(host, botName).getByRole('button', { name: `Настройки ИИ: ${botName}` });
    await openBotWardrobe(guest, botName);
    await expect(guest.getByRole('group', { name: 'Разделы гардероба' })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Сохранить образ' })).toBeDisabled();
    await guest.keyboard.press('Escape');
    await openBotWardrobe(host, botName);
    const dialog = host.getByRole('dialog', { name: `Гардероб: ${botName}` });
    await dialog.getByRole('button', { name: `Повернуть на 360°: ${botName}` }).click();
    await expect(dialog.getByRole('img', { name: `Предпросмотр: ${botName}` })).toHaveAttribute(
      'data-avatar-gesture',
      'spin',
    );
    await dialog.getByRole('button', { name: 'Человек', exact: true }).click();
    await chooseLook(host, botName, 'Лунный пилот');
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-base', 'human');
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-outfit', 'spacesuit');
    await expect(edit).toBeFocused();
    await openBotWardrobe(host, botName);
    await dialog.getByRole('button', { name: 'Робот', exact: true }).click();
    await chooseLook(host, botName, 'Неоновый гонщик');
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-base', 'robot');
    await expect(avatar(guest, botName)).toHaveAttribute('data-avatar-outfit', 'moto');
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

async function checkGestureSequence(sender: Page, observer: Page, actor: string): Promise<void> {
  const gestures = [
    ['Отличная игра', 'gg'],
    ['Смеяться', 'laugh'],
    ['Праздновать', 'cheer'],
    ['Помахать', 'wave'],
    ['Задуматься', 'think'],
    ['Слёзы радости', 'joy'],
    ['Показать класс', 'cool'],
    ['Аплодисменты', 'clap'],
    ['Бокс', 'box'],
    ['Поворот на 360°', 'spin'],
    ['Прыжок', 'jump'],
    ['Сальто', 'flip'],
    ['Вертушка', 'kick'],
    ['Шпагат', 'split'],
    ['Танец', 'dance'],
    ['Приседания', 'squat'],
    ['Звёздочка', 'jacks'],
    ['Вприсядку', 'prisyadka'],
  ] as const;
  const observed = await card(observer, actor).evaluateHandle((element) => {
    const received: string[] = [];
    const watcher = new MutationObserver(() => {
      const kind = element.getAttribute('data-gesture');
      if (kind) received.push(kind);
    });
    watcher.observe(element, { attributes: true, attributeFilter: ['data-gesture'] });
    return { received, watcher };
  });
  try {
    const buttons = sender.getByRole('group', { name: 'Жесты', exact: true });
    for (const [label] of gestures) {
      await buttons.getByRole('button', { name: label, exact: true }).click();
    }
    await expect
      .poll(() => observed.evaluate((r) => r.received), { timeout: 10_000 })
      .toEqual(gestures.map(([, gesture]) => gesture));
  } finally {
    await observed.evaluate((r) => {
      r.watcher.disconnect();
    });
    await observed.dispose();
  }
}

test('quick successive clicks on all eighteen gestures reach the other player in order', async ({
  browser,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  const host = await ruPage(browser);
  const guest = await ruPage(browser);
  try {
    await join(host, server.hostUrl, hostName);
    await join(guest, server.guestUrl, guestName);
    await checkGestureSequence(host, guest, hostName);
    await checkGestureSequence(guest, host, guestName);

    await host.getByLabel('Жесты персонажа').selectOption({ label: `ИИ · ${botName}` });
    await checkGestureSequence(host, guest, botName);
  } finally {
    await guest.close();
    await host.close();
    await server.stop();
  }
});

// Value: protects=the stage repaint; fails_when=only outfit metadata changes;
// why_new=the renderer can keep the previous frame; seam=none; no_claim=per-pixel fidelity.
test('the robot wears the poncho in the wardrobe preview and on stage', async ({ page }) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await join(page, server.hostUrl, hostName);
    const original = await paintedAvatar(page, botName);
    const previous = await avatar(page, botName).getAttribute('data-avatar-outfit');
    await openBotWardrobe(page, botName);
    const dialog = page.getByRole('dialog');
    const preview = dialog.getByRole('img', { name: `Предпросмотр: ${botName}` });
    await dialog.getByRole('button', { name: 'Солнечное родео', exact: true }).click();
    await expect(preview).toHaveAttribute('data-avatar-outfit', 'western');
    const canvas = preview.locator('canvas[data-avatar-renderer]');
    const frame = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
    const western = await frame();
    await dialog.getByRole('button', { name: 'Хранитель леса', exact: true }).click();
    await expect(preview).toHaveAttribute('data-avatar-outfit', 'poncho');
    await expect(preview.locator('canvas[data-avatar-renderer]')).toBeVisible();
    await expect.poll(frame).not.toBe(western);
    await dialog.getByRole('button', { name: 'Сохранить образ', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(avatar(page, botName)).toHaveAttribute('data-avatar-outfit', 'poncho');
    await paintedAvatar(page, botName);
    if (previous !== 'poncho') {
      await expect.poll(() => paintedAvatar(page, botName)).not.toBe(original);
    }
  } finally {
    await server.stop();
  }
});
