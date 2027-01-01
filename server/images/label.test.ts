import { expect, test } from 'bun:test';
import sharp from 'sharp';
import {
  annotateStreetViewImage,
  createThumb,
  formatImageLabel,
  headingToCardinal,
} from './label.ts';

test('headingToCardinal maps 8 sectors cleanly including wraparound', () => {
  expect(headingToCardinal(0)).toBe('N');
  expect(headingToCardinal(45)).toBe('NE');
  expect(headingToCardinal(90)).toBe('E');
  expect(headingToCardinal(135)).toBe('SE');
  expect(headingToCardinal(180)).toBe('S');
  expect(headingToCardinal(225)).toBe('SW');
  expect(headingToCardinal(270)).toBe('W');
  expect(headingToCardinal(315)).toBe('NW');
  expect(headingToCardinal(-90)).toBe('W');
});

test('annotateStreetViewImage resizes accurately, strips EXIF/XMP, and creates <=15KB thumb', async () => {
  const rawWithExif = await sharp({
    create: { width: 640, height: 640, channels: 3, background: { r: 60, g: 110, b: 160 } },
  })
    .withMetadata({ exif: { IFD0: { ImageDescription: 'SECRET_EXIF_LEAK' } } })
    .jpeg()
    .toBuffer();

  const label = formatImageLabel('observe', 90);
  expect(label.fullText).toBe('Start: 90° E');

  const out256 = await annotateStreetViewImage(rawWithExif, 256, label);
  const meta256 = await sharp(out256).metadata();
  expect(meta256.width).toBe(256);
  expect(meta256.height).toBe(256);
  expect(meta256.exif).toBeUndefined();
  expect(meta256.xmp).toBeUndefined();
  expect(out256.toString('latin1')).not.toContain('SECRET_EXIF_LEAK');

  const thumb = await createThumb(out256);
  const metaThumb = await sharp(thumb).metadata();
  expect(metaThumb.width).toBe(160);
  expect(metaThumb.height).toBe(160);
  expect(thumb.byteLength).toBeLessThanOrEqual(15 * 1024);
});
