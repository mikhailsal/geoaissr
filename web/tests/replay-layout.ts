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
