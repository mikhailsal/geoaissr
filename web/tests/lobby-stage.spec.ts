import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { defaultAvatar } from '../../shared/avatar';
import { roomBots } from './full-room';
import { startIsolatedFakeServer } from './helpers';
import { capture } from './results-screens';

const viewer = 'Луна';
const longName = 'Картограф Тихого океана';
const looks = [
  ['Аврора', 'spacesuit', 'cat-ears', '#b598ed'],
  ['Капитан', 'sailor', 'beret', '#6acccc'],
  [longName, 'slicker', 'bucket', '#f7b441'],
  ['Орбита', 'moto', 'aviator-cap', '#e97875'],
  ['Кедр', 'hoodie', 'beanie', '#74bc88'],
  ['Индиго', 'varsity', 'club-cap', '#708bde'],
  ['Искра', 'poncho', 'trail-hat', '#ea8161'],
] as const;
const slots = roomBots();
const cast = looks.map(([name, outfit, gear, color], index) => {
  const slot = slots[index];
  if (!slot) throw new Error('Missing stage fixture slot');
  return {
    ...slot,
    name,
    avatar: { ...defaultAvatar(true), outfit, gear, color, gearColor: color },
  };
});
const sizes = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 375, height: 812 },
];

async function expectClearTargets(page: Page): Promise<void> {
  const problems = await page.getByRole('article').evaluateAll((actors) => {
    const issues: string[] = [];
    for (const actor of actors) {
      const name = actor.getAttribute('aria-label') ?? '';
      const plate = actor.querySelector<HTMLButtonElement>('button.nameplate');
      const trophy = actor.querySelector<HTMLElement>('.wins-plate');
      const spin = actor.querySelector<HTMLButtonElement>('.figure button');
      if (!plate || !trophy || !spin) throw new Error(`Missing controls: ${name}`);
      for (const target of [plate, trophy, spin]) {
        const rect = target.getBoundingClientRect();
        const label = `${name}: ${target.getAttribute('aria-label') ?? ''}`;
        if (
          rect.left < -0.5 ||
          rect.right > innerWidth + 0.5 ||
          rect.top < 0 ||
          rect.bottom > innerHeight
        ) {
          issues.push(`${label} outside viewport`);
        }
        if (target !== trophy && (rect.width < 44 || rect.height < 44)) {
          issues.push(`${label} too small`);
        }
        // The decorative trophy inherits pointer-events:none. Include it in hit testing
        // without changing its stacking order or the real buttons' pointer behavior.
        const previous = target.style.pointerEvents;
        if (target === trophy) target.style.pointerEvents = 'auto';
        const points =
          target === spin
            ? ([
                [0.5, 0.25],
                [0.5, 0.5],
              ] as const)
            : ([
                [0.12, 0.5],
                [0.5, 0.5],
                [0.88, 0.5],
                [0.5, 0.15],
                [0.5, 0.85],
              ] as const);
        for (const [x, y] of points) {
          const hit = document.elementFromPoint(
            rect.left + rect.width * x,
            rect.top + rect.height * y,
          );
          if (!target.contains(hit))
            issues.push(`${label} blocked at ${x}, ${y} by ${hit?.className ?? 'nothing'}`);
        }
        if (target === trophy) target.style.pointerEvents = previous;
      }
    }
    return issues;
  });
  expect(problems).toEqual([]);
}

type Seat = {
  x: number;
  bottom: number;
  height: number;
  figureWidth: number;
  figureHeight: number;
};

function expectOneVacancy(even: Seat[], odd: Seat[]): void {
  const vacant = [...odd];
  for (const seat of even) {
    const index = vacant.findIndex((other) => Math.abs(other.x - seat.x) < 1);
    const match = vacant[index];
    if (!match) throw new Error(`Unexpected seat at x=${seat.x}`);
    expect(Math.abs(match.bottom - seat.bottom)).toBeLessThan(1);
    expect(Math.abs(match.height - seat.height)).toBeLessThan(1);
    expect(Math.abs(match.figureWidth - seat.figureWidth)).toBeLessThan(1);
    expect(Math.abs(match.figureHeight - seat.figureHeight)).toBeLessThan(1);
    vacant.splice(index, 1);
  }
  expect(vacant).toHaveLength(1);
  // Either side may be vacant in the rear, but never sacrifice a front wing.
  if (even.length > 2) expect(odd.slice(3)).toContain(vacant[0]);
}

function expectMirrored(row: Seat[]): void {
  const ordered = row.toSorted((a, b) => a.x - b.x);
  for (const [i, seat] of ordered.entries()) {
    const opposite = ordered.at(-i - 1);
    if (!opposite) throw new Error('Missing mirrored seat');
    expect(Math.abs(seat.x + opposite.x)).toBeLessThan(1);
    expect(Math.abs(seat.bottom - opposite.bottom)).toBeLessThan(1);
    expect(Math.abs(seat.height - opposite.height)).toBeLessThan(1);
  }
}

async function readSeats(page: Page): Promise<Seat[]> {
  return page.getByRole('article').evaluateAll((actors) =>
    actors.map((actor) => {
      const { left, width, bottom, height } = actor.getBoundingClientRect();
      const figure = actor.querySelector('.figure')?.getBoundingClientRect();
      if (!figure) throw new Error('Missing figure');
      return {
        x: left + width / 2 - innerWidth / 2,
        bottom,
        height,
        figureWidth: figure.width,
        figureHeight: figure.height,
      };
    }),
  );
}

function expectArrangement(seats: Seat[], width: number): void {
  const self = seats[0];
  if (!self) throw new Error('Missing viewer');
  expect(Math.abs(self.x)).toBeLessThan(1);
  expect(self.bottom).toBeGreaterThanOrEqual(Math.max(...seats.map((seat) => seat.bottom)) - 1);
  for (const seat of seats.slice(1)) expect(Math.abs(seat.x - self.x)).toBeGreaterThan(1);
  if (seats.length === 2) expect(seats[1]?.x).toBeGreaterThan(1);
  if (seats.length === 6) {
    const mean = seats.reduce((sum, seat) => sum + seat.x, 0) / seats.length;
    expect(Math.abs(mean)).toBeLessThan(width * 0.04);
    expect(seats.filter(({ x }) => x < -1).length).toBeGreaterThanOrEqual(2);
    expect(seats.filter(({ x }) => x > 1).length).toBeGreaterThanOrEqual(2);
  }
  if (seats.length !== 7) return;
  const front = seats.slice(0, 3);
  const rear = seats.slice(3).sort((a, b) => a.bottom - b.bottom);
  expectMirrored(front);
  expect(Math.max(...rear.map((seat) => seat.bottom))).toBeLessThan(
    Math.min(...front.map((seat) => seat.bottom)),
  );
  if (width === 375) {
    expectMirrored(rear.slice(0, 2));
    expectMirrored(rear.slice(2));
    const [back, middle] = [rear[0], rear[2]];
    if (!back || !middle) throw new Error('Missing rear pairs');
    expect(middle.bottom).toBeGreaterThan(back.bottom + 1);
  } else {
    expectMirrored(rear);
    expect(Math.max(...rear.map((seat) => seat.height))).toBeLessThan(
      Math.min(...front.map((seat) => seat.height)),
    );
    const stagger = seats.toSorted((a, b) => a.x - b.x).map((seat) => front.includes(seat));
    expect(stagger).toEqual([false, true, false, true, false, true, false]);
  }
}

async function waitForStageLayout(page: Page, height: number): Promise<void> {
  const scene = page.getByRole('region', { name: 'Сцена лобби' });
  await expect(scene).toHaveCSS('min-height', `${height}px`);
  // A seat can resize before its figure's container units update. Wait for both
  // to settle across paints, even on main where capture() skips the screenshot.
  await scene.evaluate(async (stage) => {
    const layout = async () => {
      await new Promise<number>((resolve) => requestAnimationFrame(resolve));
      return JSON.stringify(
        Array.from(stage.querySelectorAll('.seats, article, .figure'), (node) =>
          node.getBoundingClientRect(),
        ),
      );
    };
    let previous = await layout();
    let current = await layout();
    while (previous !== current) {
      previous = current;
      current = await layout();
    }
  });
}

async function inspectPage(
  page: Page,
  count: number,
  current: number,
  screenshotLabel = String(count),
): Promise<Map<number, Seat[]>> {
  const layouts = new Map<number, Seat[]>();
  const names = [
    viewer,
    ...cast.slice((current - 1) * 6, Math.min(current * 6, count - 1)).map((bot) => bot.name),
  ];
  const pager = page.getByRole('navigation', { name: 'Страницы сцены' });
  for (const { width, height } of current === 1 ? sizes : sizes.toReversed()) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    if (count === 8) await expect(pager).toContainText(`${current} / 2`);
    else await expect(pager).toHaveCount(0);
    const actors = page.getByRole('article');
    await expect(actors.locator('canvas[data-avatar-renderer]:visible')).toHaveCount(names.length);
    await expect(page.getByText('Загружаем персонажей', { exact: true })).toHaveCount(0);
    await expect(page.locator('.lineup .pedestal:visible')).toHaveCount(names.length);
    await expect(actors.locator('.nameplate')).toHaveText(
      names.map((name) => `${name} · ${name === viewer ? 'Вы' : 'ИИ'}`),
    );
    expect(
      await actors.evaluateAll((items) => items.map((item) => item.getAttribute('aria-label'))),
    ).toEqual(names);
    await expect(actors.locator('.wins-plate:visible')).toHaveText(names.map(() => '0'));
    await waitForStageLayout(page, height);
    await capture(page, `lobby-stage-${screenshotLabel}-p${current}-${width}x${height}`);
    await expectClearTargets(page);
    const seats = await readSeats(page);
    expectArrangement(seats, width);
    layouts.set(width, seats);
    if (width === 375 && names.includes(longName)) {
      const label = page.getByRole('article', { name: longName }).locator('.nameplate span');
      await expect(label).toHaveCSS('text-overflow', 'ellipsis');
      expect(
        await label.evaluate((node) => node.scrollWidth > node.clientWidth && node.clientWidth > 0),
      ).toBe(true);
    }
  }
  return layouts;
}

async function inspectWithOneFewer(
  page: Page,
  count: number,
  odd: Map<number, Seat[]>,
): Promise<void> {
  const last = cast[count - 2];
  if (!last) throw new Error('Missing final bot');
  await page.getByRole('button', { name: 'Список ИИ' }).click();
  const toggle = page.getByRole('button', { name: `Участвует: ${last.name}`, exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  const even = await inspectPage(page, count - 1, 1, count === 7 ? '7-to-6' : undefined);
  for (const [width, seats] of even) {
    const reference = odd.get(width);
    if (!reference) throw new Error(`Missing odd layout at ${width}px`);
    expectOneVacancy(seats, reference);
  }
}

for (const count of [1, 3, 5, 6, 7, 8]) {
  const paired = [3, 5, 7].includes(count);
  const counts = paired ? `${count} and ${count - 1}` : String(count);
  test(`stage preserves identity and reachable controls across layouts with ${counts} characters`, async ({
    page,
  }) => {
    const bots =
      count === 1
        ? cast.slice(0, 1).map((bot) => ({ ...bot, enabled: false }))
        : cast.slice(0, count - 1);
    const room = await startIsolatedFakeServer({ bots });
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(room.hostUrl);
      await page.getByLabel('Ваше имя').fill(viewer);
      await page.getByTestId('diagnostics-consent').check();
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.getByRole('button', { name: 'Понятно', exact: true }).click();
      const layouts = await inspectPage(page, count, 1);
      if (paired) await inspectWithOneFewer(page, count, layouts);
      if (count !== 8) return;
      await page.getByRole('button', { name: 'Следующие участники' }).click();
      await inspectPage(page, count, 2);
      await page.getByRole('button', { name: 'Настройки ИИ: Искра' }).click();
      await expect(page.getByLabel('Имя бота')).toHaveValue('Искра');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Предыдущие участники' }).click();
      await page.getByRole('button', { name: `Настройки ИИ: ${longName}` }).click();
      await expect(page.getByLabel('Имя бота')).toHaveValue(longName);
    } finally {
      await room.stop();
    }
  });
}
