import { expect, type Page } from '@playwright/test';
import { capture } from './results-screens';
import { openRoundRoster } from './round-roster';

function pane(page: Page) {
  return page.getByRole('region', { name: 'Результаты раунда', exact: true });
}

async function expectControls(page: Page) {
  const next = page.getByRole('button', { name: 'Дальше' });
  await expect(next).toBeEnabled();
  const summary = pane(page).getByRole('region', { name: 'Сводка за раунд' });
  for (const control of [
    pane(page).getByRole('heading', { name: 'Результаты' }),
    pane(page).getByRole('columnheader', { name: 'Участник' }),
    summary,
    summary.getByText('Все вместе'),
    summary.getByRole('region', { name: 'Счёт люди против ИИ' }),
    page.getByTestId('offline-results-map'),
    next,
  ]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  const map = await page.getByTestId('offline-results-map').boundingBox();
  const table = await pane(page).getByRole('table').boundingBox();
  if (!map || !table) throw new Error('Missing map or round table');
  expect(map.x + map.width).toBeLessThanOrEqual(table.x);
  await expect(pane(page).getByRole('columnheader')).toContainText([
    '#',
    'Участник',
    'Дистанция',
    'За раунд',
  ]);
}

// The sticky header can cover a row even when IntersectionObserver reports 100%.
async function measure(page: Page) {
  const section = pane(page);
  const summary = section.getByRole('region', { name: 'Сводка за раунд' });
  const boundary = await summary.evaluate((el) => el.getBoundingClientRect().top);
  return section.locator('.table-scroll').evaluate((list, summaryTop) => {
    const header = list.querySelector('thead')?.getBoundingClientRect();
    if (!header) throw new Error('No round header');
    const box = list.getBoundingClientRect();
    const top = Math.max(0, box.top, header.bottom);
    const bottom = Math.min(innerHeight, box.bottom, summaryTop);
    const rows = [...list.querySelectorAll('tbody tr')];
    const complete = rows.map((row) => {
      const rect = row.getBoundingClientRect();
      if (rect.top < top || rect.bottom > bottom || !rect.height) return false;
      const content = row.querySelectorAll('td, td *, button');
      return Array.from(content).every((part) => {
        const r = part.getBoundingClientRect();
        // Ignore display:contents, screen-reader-only labels and closed tooltips.
        if (r.width <= 1 || r.height <= 1 || part instanceof SVGElement) return true;
        return (
          r.left >= Math.max(0, box.left) &&
          r.right <= Math.min(innerWidth, box.right) &&
          r.top >= rect.top &&
          r.bottom <= rect.bottom &&
          (getComputedStyle(part).overflowX === 'visible' || part.scrollWidth <= part.clientWidth)
        );
      });
    });
    const outerScrollers: string[] = [];
    for (let parent = list.parentElement; parent; parent = parent.parentElement) {
      if (
        parent.scrollHeight > parent.clientHeight &&
        ['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)
      ) {
        outerScrollers.push(parent.className);
      }
    }
    return {
      complete,
      outerScrollers,
      offset: list.scrollTop,
      headerVisible: header.top >= box.top && header.bottom <= bottom,
      horizontal: list.scrollWidth - list.clientWidth,
      windowScroll: window.scrollY,
      remaining: list.scrollHeight - list.clientHeight - list.scrollTop,
    };
  }, boundary);
}

async function expectHealthLines(page: Page, count: number) {
  const hits = pane(page).getByTestId('damage-result');
  await expect(hits).toHaveCount(count);
  // Offscreen counters intentionally wait for first exposure. Don't scroll to start them.
  await expect
    .poll(() =>
      hits.evaluateAll((items) =>
        items.every((el) => {
          const bounds = el.closest('.table-scroll')?.getBoundingClientRect();
          const rect = el.getBoundingClientRect();
          if (bounds && rect.bottom > bounds.bottom) return true;
          return (
            !el.querySelector('.draining') &&
            el
              .getAnimations({ subtree: true })
              .every((animation) => animation.playState === 'finished')
          );
        }),
      ),
    )
    .toBe(true);
  const lines = await hits.evaluateAll((items) =>
    items.map((item, i) => {
      const parts = Array.from(item.querySelectorAll('.health-bar, .hp, b'), (part) =>
        part.getBoundingClientRect(),
      );
      return (
        parts.length === (i ? 3 : 2) &&
        parts.every((rect) => rect.width > 0) &&
        Math.max(...parts.map((r) => r.top)) < Math.min(...parts.map((r) => r.bottom))
      );
    }),
  );
  expect(lines).toEqual(Array.from({ length: count }, () => true));
}

async function scrollToLast(page: Page, mode: 'rounds' | 'damage') {
  const list = pane(page).locator('.table-scroll');
  await list.hover();
  await page.mouse.wheel(0, await list.evaluate((el) => el.scrollHeight));
  const last = list.getByRole('row').last();
  await expect(last.getByRole('button', { name: 'Тим' })).toBeInViewport({ ratio: 1 });
  if (mode === 'damage') {
    await expect(last.getByText('5 200 HP', { exact: true })).toBeVisible();
  }
  const after = await measure(page);
  expect(after.complete.at(-1)).toBe(true);
  expect(after.windowScroll).toBe(0);
  expect(after.headerVisible).toBe(true);
  await expectControls(page);
  await last.getByRole('button', { name: 'Тим' }).click();
  await expect(last.getByRole('button', { name: 'Тим' })).toHaveAttribute('aria-pressed', 'true');
}

export async function countRoundRows(
  page: Page,
  url: string,
  count: 4 | 12,
  mode: 'rounds' | 'damage',
) {
  await openRoundRoster(page, url, count, mode);
  await expect(pane(page).getByText('Все вместе')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  if (mode === 'damage') {
    await expectHealthLines(page, count);
    const goal = pane(page).getByText(`В борьбе за победу: ${count} из ${count}`);
    const heading = await pane(page).getByRole('heading', { name: 'Результаты' }).boundingBox();
    const status = await goal.boundingBox();
    if (!heading || !status) throw new Error('Missing round heading or HP status');
    expect(status.x).toBeGreaterThanOrEqual(heading.x + heading.width);
    expect(Math.abs(status.y - heading.y)).toBeLessThan(heading.height);
  } else await expect(pane(page).getByTestId('damage-result')).toHaveCount(0);
  await expectControls(page);
  const before = await measure(page);
  const whole = before.complete.filter(Boolean).length;
  const size = page.viewportSize();
  if (!size) throw new Error('Missing viewport');
  await capture(page, `round-${count}-${mode}-${size.width}x${size.height}-${whole}-whole`);
  expect(before.complete).toHaveLength(count);
  expect(before).toMatchObject({
    offset: 0,
    horizontal: 0,
    windowScroll: 0,
    outerScrollers: [],
    headerVisible: true,
  });
  expect(before.complete.slice(0, whole)).not.toContain(false);
  await expect(pane(page).getByRole('button', { name: 'почему?' })).toHaveCount(count - 1);
  if (before.remaining > 0 && count === 12) await scrollToLast(page, mode);
  return whole;
}
