import { expect, test } from 'bun:test';
import { OrthographicCamera } from 'three';
import { defaultAvatar } from '../../../../shared/avatar';
import { createAvatar, Rasterizer } from './rig';

// Isolate each animated finger group head-on at 100 pixels per world unit.
// Count opaque runs across the distal fingers, not meshes hidden inside a mitten.
function runs(pixels: Uint8ClampedArray, row: number): number {
  let count = 0;
  let solid = false;
  for (let x = 0; x < 32; x++) {
    const filled = Boolean(pixels[4 * (32 * row + x) + 3]);
    if (filled && !solid) count++;
    solid = filled;
  }
  return count;
}

test('both relaxed hands have four distinct fingertip silhouettes at lobby scale', () => {
  const rig = createAvatar(defaultAvatar(false));
  try {
    const raster = new Rasterizer();
    raster.setSize(32, 20);
    const camera = new OrthographicCamera(-0.16, 0.16, 0.04, -0.16);
    camera.position.z = 1;
    for (const { fingers } of rig.bindings.arms) {
      const isolated = fingers.clone();
      isolated.position.set(0, 0, 0);
      const pixels = raster.render(isolated, camera);
      expect([10, 11, 12].some((row) => runs(pixels, row) === 4)).toBe(true);
    }
  } finally {
    rig.dispose();
  }
});
