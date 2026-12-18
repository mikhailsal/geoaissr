import { expect, test } from '@playwright/test';
import { enroll, startRooms } from './account-rooms-helpers';

// /ship: Value: protects=opening and exiting statistics from an empty directory;
// fails_when=statistics require a seat or closing the archive loses the directory;
// why_new=in-room statistics do not exercise this entry; seam=none; no_claim=historical frame rendering.
test('directory statistics open and return without creating a room', async ({ page }) => {
  const server = await startRooms();
  try {
    await enroll(page, server.url, 'archive-owner');
    await page.getByRole('button', { name: 'Статистика', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Статистика' });
    await expect(dialog.getByText(/Сыграйте первую партию/)).toBeVisible();
    await dialog.getByRole('button', { name: 'К комнатам' }).first().click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Пока нет открытых комнат')).toBeVisible();
  } finally {
    await server.stop();
  }
});
