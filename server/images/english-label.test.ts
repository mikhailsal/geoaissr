import { expect, test } from 'bun:test';
import sharp from 'sharp';
import { annotateStreetViewImage, formatImageLabel } from './label.ts';

test('English frame captions use the rounded heading for both degrees and direction', () => {
  expect(formatImageLabel('observe', 359.5).fullText).toBe('Start: 0° N');
  expect(formatImageLabel('look', -45).fullText).toBe('Look: 315° NW');
  expect(formatImageLabel('move', 22.49).fullText).toBe('Step 1: 22° N');
  expect(formatImageLabel('move', 22.5, 12).fullText).toBe('Step 12: 23° NE');
});

test('the smallest badge renders distinct Latin compass glyphs at the same position', async () => {
  const raw = await sharp({
    create: { width: 256, height: 256, channels: 3, background: 'black' },
  })
    .png()
    .toBuffer();
  const step = formatImageLabel('move', 315, 12);
  const west = await annotateStreetViewImage(raw, 256, step);
  const east = await annotateStreetViewImage(raw, 256, { ...step, direction: 'NE' });
  expect(west.equals(east)).toBe(false);
  const prefix = await annotateStreetViewImage(raw, 256, { ...step, prefix: 'Look:' });
  expect(west.equals(prefix)).toBe(false);
});
