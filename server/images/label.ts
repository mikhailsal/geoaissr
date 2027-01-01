import path from 'node:path';
import sharp from 'sharp';
import type { BotImageSize } from '../../shared/bot-tools.ts';

const FONT_LAT = path.resolve(
  import.meta.dir,
  '../../node_modules/@fontsource-variable/onest/files/onest-latin-wght-normal.woff2',
);

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function normalizeHeadingDeg(heading: number): number {
  const mod = ((Math.round(heading) % 360) + 360) % 360;
  return mod;
}

export function headingToCardinal(heading: number): string {
  const deg = ((heading % 360) + 360) % 360;
  const idx = Math.floor((deg + 22.5) / 45) % 8;
  return CARDINALS[idx] ?? 'N';
}

export function formatImageLabel(
  action: 'observe' | 'look' | 'move',
  heading: number,
  step?: number,
): { prefix: string; degrees: string; direction: string; fullText: string } {
  const deg = normalizeHeadingDeg(heading);
  const direction = headingToCardinal(deg);
  const prefix =
    action === 'observe' ? 'Start:' : action === 'look' ? 'Look:' : `Step ${step ?? 1}:`;
  const degrees = `${deg}°`;
  return {
    prefix,
    degrees,
    direction,
    fullText: `${prefix} ${degrees} ${direction}`,
  };
}

function escapePango(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function renderTextPng(text: string, colorHex: string, pangoSize: number): Promise<Buffer> {
  return sharp({
    text: {
      text: `<span foreground="${colorHex}" size="${pangoSize}">${escapePango(text)}</span>`,
      font: 'Onest',
      fontfile: FONT_LAT,
      rgba: true,
      dpi: 96,
    },
  })
    .png()
    .toBuffer();
}

export async function annotateStreetViewImage(
  rawBuffer: Buffer,
  size: BotImageSize,
  parts: { prefix: string; degrees: string; direction: string },
): Promise<Buffer> {
  const pangoSize = size <= 256 ? 13_500 : size <= 400 ? 15_500 : 17_500;
  const [prefixPng, degPng, dirPng] = await Promise.all([
    renderTextPng(parts.prefix, '#F4F1EA', pangoSize),
    renderTextPng(parts.degrees, '#FFD23F', pangoSize),
    renderTextPng(parts.direction, '#FFD23F', pangoSize),
  ]);

  const [mPrefix, mDeg, mDir] = await Promise.all([
    sharp(prefixPng).metadata(),
    sharp(degPng).metadata(),
    sharp(dirPng).metadata(),
  ]);

  const padX = 10;
  const padY = 6;
  const gap = 5;
  const w1 = mPrefix.width;
  const w2 = mDeg.width;
  const w3 = mDir.width;
  const textH = Math.max(mPrefix.height, mDeg.height, mDir.height, 16);
  const pillW = Math.min(size - 16, padX * 2 + w1 + gap + w2 + gap + w3);
  const pillH = Math.max(24, textH + padY * 2);

  const badge = await sharp({
    create: {
      width: pillW,
      height: pillH,
      channels: 4,
      background: { r: 20, g: 23, b: 27, alpha: 0.82 },
    },
  })
    .composite([
      { input: prefixPng, left: padX, top: Math.round((pillH - mPrefix.height) / 2) },
      { input: degPng, left: padX + w1 + gap, top: Math.round((pillH - mDeg.height) / 2) },
      {
        input: dirPng,
        left: padX + w1 + gap + w2 + gap,
        top: Math.round((pillH - mDir.height) / 2),
      },
    ])
    .png()
    .toBuffer();

  return sharp(rawBuffer)
    .resize(size, size, { fit: 'cover' })
    .composite([{ input: badge, left: 8, top: 8 }])
    .jpeg({ quality: 85 })
    .toBuffer();
}

export async function createThumb(labeledBuffer: Buffer): Promise<Buffer> {
  const base = sharp(labeledBuffer).resize(160, 160, { fit: 'cover' });
  for (const quality of [72, 55, 38, 25]) {
    const out = await base.clone().jpeg({ quality }).toBuffer();
    if (out.byteLength <= 15 * 1024 || quality === 25) {
      return out;
    }
  }
  return base.jpeg({ quality: 25 }).toBuffer();
}
