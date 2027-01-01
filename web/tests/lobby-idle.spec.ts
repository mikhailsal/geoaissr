import { expect, type Locator } from '@playwright/test';
import { test } from './russian-ui';
import { startIsolatedFakeServer } from './helpers';

function pixels(canvas: Locator): Promise<string> {
  return canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL());
}

async function expectMoving(canvas: Locator): Promise<void> {
  await expect(canvas).toBeInViewport();
  for (let frame = 0; frame < 2; frame++) {
    const first = await pixels(canvas);
    await expect.poll(async () => (await pixels(canvas)) !== first).toBe(true);
  }
}

async function expectStill(canvas: Locator): Promise<void> {
  await expect
    .poll(() =>
      canvas.evaluate(async (element: HTMLCanvasElement) => {
        const first = element.toDataURL();
        await new Promise((resolve) => setTimeout(resolve, 500));
        return first === element.toDataURL();
      }),
    )
    .toBe(true);
}

test('idle rigs move on stage and in the wardrobe, pause offscreen and respect reduced motion', async ({
  page,
}) => {
  const server = await startIsolatedFakeServer({ seedBot: true });
  try {
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Полина');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByRole('button', { name: 'Понятно', exact: true }).click();
    const human = page
      .getByRole('img', { name: 'Аватар Полина' })
      .locator('canvas[data-avatar-renderer]');
    const robot = page
      .getByRole('img', { name: 'Аватар Клод' })
      .locator('canvas[data-avatar-renderer]');
    await Promise.all([expectMoving(human), expectMoving(robot)]);

    await page.getByRole('button', { name: /^Мой персонаж: /u }).click();
    const preview = page.getByRole('dialog').locator('canvas[data-avatar-renderer]');
    await Promise.all([expectMoving(preview), expectStill(human), expectStill(robot)]);
    await page.getByRole('button', { name: 'Робот', exact: true }).click();
    await expectMoving(preview);
    await page.keyboard.press('Escape');
    await Promise.all([expectMoving(human), expectMoving(robot)]);

    await page.getByRole('button', { name: 'Настройки партии', exact: true }).click();
    await Promise.all([expectStill(human), expectStill(robot)]);
    await page.keyboard.press('Escape');

    // The lobby fits one screen. Move its lineup to exercise the real intersection observer.
    const lineup = page.locator('.lineup');
    await lineup.evaluate((element: HTMLElement) => {
      element.style.translate = '0 -200vh';
    });
    await expect(human).not.toBeInViewport();
    await expect(robot).not.toBeInViewport();
    await Promise.all([expectStill(human), expectStill(robot)]);
    await lineup.evaluate((element: HTMLElement) => {
      element.style.translate = '';
    });
    await expectMoving(human);

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([expectStill(human), expectStill(robot)]);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await Promise.all([expectMoving(human), expectMoving(robot)]);
  } finally {
    await server.stop();
  }
});

test('reduced motion shows a gesture that waited for another to finish', async ({ page }) => {
  const server = await startIsolatedFakeServer();
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(server.hostUrl);
    await page.getByLabel('Ваше имя').fill('Полина');
    await page.getByTestId('diagnostics-consent').check();
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    await page.getByRole('button', { name: 'Понятно', exact: true }).click();
    const figure = page
      .getByRole('img', { name: 'Аватар Полина' })
      .locator('canvas[data-avatar-renderer]');
    await expectStill(figure);
    const standing = await pixels(figure);

    await page.getByRole('button', { name: 'Шпагат', exact: true }).click();
    await expect.poll(async () => (await pixels(figure)) !== standing).toBe(true);
    const split = await pixels(figure);
    // Pressed during the split: it waits until the figure is back on its feet.
    await page.getByRole('button', { name: 'Отличная игра', exact: true }).click();
    // Sampled often: the gesture is on show for two seconds and must be caught in them.
    await expect.poll(async () => (await pixels(figure)) !== split, { intervals: [50] }).toBe(true);
    // The next picture is the gesture that waited, not the figure at rest.
    expect(await pixels(figure)).not.toBe(standing);
    await expect.poll(() => pixels(figure)).toBe(standing);
  } finally {
    await server.stop();
  }
});
