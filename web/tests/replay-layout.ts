import { expect, type Locator } from '@playwright/test';

export async function assertReplayMobileControls(replay: Locator, width: number): Promise<void> {
  const header = replay.locator('header');
  const buttons = await header.getByRole('button').all();
  const links = await header.getByRole('link').all();
  expect(buttons.length).toBeGreaterThan(0);
  expect(links).toHaveLength(4);
  for (const control of [...buttons, ...links]) {
    const box = await control.boundingBox();
    if (!box) throw new Error('A replay control is missing');
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
}

export async function assertReplayDesktopHeader(replay: Locator): Promise<void> {
  const header = replay.locator('header');
  const heading = header.getByRole('heading', { name: 'Разбор партии' });
  const round = header.getByRole('button', { name: 'Раунд 1 · Россия', exact: true });
  const country = header.getByText('Россия', { exact: true });
  const panorama = header.getByRole('link', { name: 'Панорама', exact: true });
  for (const [label, control] of [
    [heading, round],
    [country, panorama],
  ] as const) {
    const titleBox = await label.boundingBox();
    const controlBox = await control.boundingBox();
    if (!titleBox || !controlBox) throw new Error('A replay header group is missing');
    expect(titleBox.y).toBeLessThan(controlBox.y + controlBox.height);
    expect(controlBox.y).toBeLessThan(titleBox.y + titleBox.height);
  }
}

export async function assertReplayColumns(replay: Locator): Promise<void> {
  await replay.evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
  });
  const map = replay.locator('.replay-header + .map');
  const answers = replay.locator('.answers');
  const [left, right] = await Promise.all([map.boundingBox(), answers.boundingBox()]);
  if (!left || !right) throw new Error('Missing replay map or scores');
  expect(left.x + left.width).toBeLessThanOrEqual(right.x + 1);
  expect(Math.abs(left.y - right.y)).toBeLessThan(1);
  await expect(answers.locator('.answer').last()).toBeInViewport({ ratio: 1 });
}
