import { projectColumn, TILE_SIDE, type NmpzTilePlan, type TileAddress } from '$shared/nmpz-tiles';

/** Bounding rectangle for the visible texels, unwrapped around the camera, plus filtering edges. */
function sourceWindow(plan: NmpzTilePlan) {
  const middle = projectColumn(plan, plan.width / 2);
  const left = Math.floor(projectColumn(plan, 0).u);
  const top = Math.floor(middle.v(0));
  const width = Math.floor(projectColumn(plan, plan.width - 1).u) + 2 - left;
  const height = Math.floor(middle.v(plan.height - 1)) + 2 - top;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No tile canvas');
  return { context, left, top, width, height };
}

async function drawTile(
  target: ReturnType<typeof sourceWindow>,
  plan: NmpzTilePlan,
  tile: TileAddress,
  url: string,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Tile download failed');
  const bitmap = await createImageBitmap(await response.blob());
  try {
    signal.throwIfAborted();
    const x = tile.x * TILE_SIDE;
    const y = tile.y * TILE_SIDE;
    const w = Math.min(TILE_SIDE, plan.imageWidth - x);
    const h = Math.min(TILE_SIDE, plan.imageHeight - y);
    if (bitmap.width < w || bitmap.height < h) throw new Error('Incomplete tile');
    // A view crossing longitude ±180° needs pixels from the other end of the same panorama.
    for (const shift of [-plan.imageWidth, 0, plan.imageWidth]) {
      const left = x + shift - target.left;
      if (left < target.width && left + w > 0) {
        target.context.drawImage(bitmap, 0, 0, w, h, left, y - target.top, w, h);
      }
    }
  } finally {
    bitmap.close();
  }
}

/** Bilinear filtering at the exact same source positions on every screen, including tile edges. */
function project(plan: NmpzTilePlan, source: ReturnType<typeof sourceWindow>, output: ImageData) {
  const { context, width, height, left, top } = source;
  const pixels = context.getImageData(0, 0, width, height).data;
  for (let x = 0; x < plan.width; x++) {
    const { u, v } = projectColumn(plan, x);
    const fx = u - Math.floor(u);
    for (let y = 0; y < plan.height; y++) {
      const row = v(y);
      const fy = row - Math.floor(row);
      const a = ((Math.floor(row) - top) * width + Math.floor(u) - left) * 4;
      const b = a + width * 4;
      const index = (y * plan.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const upper = (pixels[a + c] ?? 0) * (1 - fx) + (pixels[a + c + 4] ?? 0) * fx;
        const lower = (pixels[b + c] ?? 0) * (1 - fx) + (pixels[b + c + 4] ?? 0) * fx;
        output.data[index + c] = upper * (1 - fy) + lower * fy;
      }
      output.data[index + 3] = 255;
    }
  }
}

/** The pilot only loads synthetic, same-origin fixture tiles. No Google session or API key. */
export async function renderNmpzTiles(
  canvas: HTMLCanvasElement,
  plan: NmpzTilePlan,
  frameUrl: string,
  signal: AbortSignal,
): Promise<void> {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No output canvas');
  const source = sourceWindow(plan);
  await Promise.all(
    plan.tiles.map((tile) =>
      drawTile(source, plan, tile, `${frameUrl}/tiles/${plan.zoom}/${tile.x}/${tile.y}`, signal),
    ),
  );
  signal.throwIfAborted();
  const output = context.createImageData(plan.width, plan.height);
  project(plan, source, output);
  context.putImageData(output, 0, 0);
}
