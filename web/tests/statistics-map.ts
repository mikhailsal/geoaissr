import { expect, type Locator } from '@playwright/test';
import { getParticipantColor, type ParticipantColorId } from '../../shared/colors';

export async function clickArchivedPin(canvas: Locator, color: ParticipantColorId): Promise<void> {
  await clickPaintedPin(canvas, getParticipantColor(color).hex, 'archived pin');
}

export async function clickAnswerMarker(canvas: Locator): Promise<void> {
  await clickPaintedPin(canvas, '#FFD23F', 'answer marker');
}

async function clickPaintedPin(canvas: Locator, hex: string, label: string): Promise<void> {
  async function findPin() {
    return canvas.evaluate((node: HTMLCanvasElement, fill) => {
      const context = node.getContext('2d');
      if (!context) return null;
      const { width, height } = node;
      const colorNumber = Number.parseInt(fill.slice(1), 16);
      const red = (colorNumber >> 16) & 255;
      const green = (colorNumber >> 8) & 255;
      const blue = colorNumber & 255;
      const { data } = context.getImageData(0, 0, width, height);
      const painted = (index: number) =>
        data[index] === red && data[index + 1] === green && data[index + 2] === blue;
      let best: { x: number; y: number } | null = null;
      let mostPaint = 35;
      // A marker has a filled disk. A connector line in the same color is only a few pixels wide.
      for (let y = 4; y < height - 4; y += 1) {
        for (let x = 4; x < width - 4; x += 1) {
          const index = (y * width + x) * 4;
          if (!painted(index)) continue;
          let count = 0;
          for (let dy = -4; dy <= 4; dy += 1) {
            for (let dx = -4; dx <= 4; dx += 1) {
              count += Number(painted(index + (dy * width + dx) * 4));
            }
          }
          if (count <= mostPaint) continue;
          mostPaint = count;
          best = { x, y };
        }
      }
      return best
        ? { x: (best.x / width) * node.clientWidth, y: (best.y / height) * node.clientHeight }
        : null;
    }, hex);
  }
  await expect
    .poll(findPin, { message: `The ${label} should be painted on the map` })
    .not.toBeNull();
  const position = await findPin();
  if (!position) throw new Error('The painted pin disappeared');
  await canvas.click({ position });
}
