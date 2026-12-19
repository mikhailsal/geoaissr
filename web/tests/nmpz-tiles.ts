import { expect, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { NmpzFrameView } from '../../shared/nmpz';

/** Encode column and row in red/green. Blue stripes change every two source pixels. */
async function tilePng(x: number, y: number): Promise<Buffer> {
  const data = Buffer.alloc(512 * 512 * 3);
  for (let row = 0; row < 512; row++) {
    for (let col = 0; col < 512; col++) {
      const i = (row * 512 + col) * 3;
      data[i] = x * 16;
      data[i + 1] = y * 32 + Math.floor(row / 16);
      data[i + 2] = col % 4 < 2 ? 0 : 255;
    }
  }
  return sharp(data, { raw: { width: 512, height: 512, channels: 3 } })
    .png()
    .toBuffer();
}

export async function serveSyntheticTiles(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/thumb/*/tiles/*/*/*', async (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    const parts = path.split('/');
    const body = await tilePng(Number(parts.at(-2)), Number(parts.at(-1)));
    await route.fulfill({ contentType: 'image/png', body });
  });
  return requests;
}

export function expectedTileRequests(frame: NmpzFrameView): string[] {
  const plan = frame.tilePlan;
  if (!plan) throw new Error('Missing round tile plan');
  expect(frame).toMatchObject({
    width: 640,
    height: 360,
    displaySize: { width: 1280, height: 800 },
  });
  expect(plan).toMatchObject({
    width: 1280,
    height: 720,
    zoom: 4,
    imageWidth: 6656,
    imageHeight: 3328,
  });
  expect(plan.centerX).toBeCloseTo((((frame.heading + 180) % 360) / 360) * 6656, 6);
  expect(plan.tiles.length).toBeGreaterThan(0);
  return plan.tiles.map(({ x, y }) => `${frame.url}/tiles/4/${x}/${y}`).sort();
}

export async function readHdFrame(page: Page, cssWidth: number): Promise<string> {
  const canvas = page.getByTestId('nmpz-tiles');
  await expect(canvas).toBeVisible({ timeout: 12_000 });
  await expect(canvas).toHaveJSProperty('width', 1280);
  await expect(canvas).toHaveJSProperty('height', 720);
  await expect(canvas).toHaveCSS('width', `${cssWidth}px`);
  await expect(canvas).toHaveCSS('height', `${(cssWidth * 9) / 16}px`);
  await expect(
    page.locator('.pano-root, [data-testid="nmpz-panorama"], img[src^="/thumb/"]'),
  ).toHaveCount(0);
  const result = await canvas.evaluate(async (node: HTMLCanvasElement) => {
    const ctx = node.getContext('2d');
    if (!ctx) throw new Error('Missing canvas');
    const { width, height } = node;
    const { data } = ctx.getImageData(0, 0, width, height);
    const line = width * (height / 2) * 4;
    let changes = 0;
    for (let x = 1; x < width; x++) {
      const blue = line + x * 4 + 2;
      const bright = Number(data[blue]) >= 128;
      if (bright !== Number(data[blue - 4]) >= 128) changes++;
    }
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(data));
    return {
      changes,
      green: [0, height / 2, height - 1].map((y) => data[(width * y + width / 2) * 4 + 1]),
      digest: Array.from(new Uint8Array(digest)).join(','),
    };
  });
  // A stretched 640-wide still cannot retain this many alternating bars on the horizon.
  expect(result.changes).toBeGreaterThan(800);
  expect(result.green).toEqual([70, 104, 137]);
  return result.digest;
}
