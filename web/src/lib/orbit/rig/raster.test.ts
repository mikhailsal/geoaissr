// Value: protects=Rasterizer paints the nearest lit triangle, culls back faces, skips hidden meshes; fails_when=depth test, culling or visibility check is lost or inverted;
// why_new=framing.test.ts only checks the card edge, not pixels; seam=none; no_claim=lighting values and WebGL parity (flat basic material, orthographic camera only)
import { expect, test } from 'bun:test';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  type Object3D,
} from 'three';
import { Rasterizer } from './raster';

const SIZE = 16;

/** A triangle that covers the middle of the card at depth `z`; counter-clockwise seen from +z. */
function triangle(color: number, z: number, flip = false): Mesh {
  const geometry = new BufferGeometry();
  const corners = [-1, -1, z, 1, -1, z, 0, 1, z];
  const flipped = [-1, -1, z, 0, 1, z, 1, -1, z];
  geometry.setAttribute('position', new Float32BufferAttribute(flip ? flipped : corners, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  return new Mesh(geometry, new MeshBasicMaterial({ color }));
}

function draw(...parts: Object3D[]): Uint8ClampedArray {
  const root = new Group();
  root.add(...parts);
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  camera.position.set(0, 0, 5);
  const raster = new Rasterizer();
  raster.setSize(SIZE, SIZE);
  return raster.render(root, camera).slice();
}

/** The red, green, blue and alpha bytes of the pixel at the middle of the card. */
function centre(pixels: Uint8ClampedArray): number[] {
  const at = ((SIZE >> 1) * SIZE + (SIZE >> 1)) * 4;
  return [...pixels.slice(at, at + 4)];
}

test('the nearer triangle wins a pixel whatever the order they are drawn in', () => {
  const near = triangle(0xff0000, 1);
  const far = triangle(0x0000ff, -1);
  for (const order of [
    [near, far],
    [far, near],
  ]) {
    const [r, g, b, a] = centre(draw(...order));
    expect(a).toBe(255);
    expect(r).toBeGreaterThan(g ?? 0);
    expect(r).toBeGreaterThan(b ?? 0);
  }
});

test('pixels outside every triangle stay transparent', () => {
  const pixels = draw(triangle(0xff0000, 0));
  expect([...pixels.slice(0, 4)]).toEqual([0, 0, 0, 0]);
  expect(pixels.some((byte, i) => i % 4 === 3 && byte === 255)).toBe(true);
});

test('a back face and a hidden mesh draw nothing', () => {
  expect(centre(draw(triangle(0xff0000, 0, true)))[3]).toBe(0);
  const hidden = triangle(0xff0000, 0);
  hidden.visible = false;
  expect(centre(draw(hidden))[3]).toBe(0);
});
