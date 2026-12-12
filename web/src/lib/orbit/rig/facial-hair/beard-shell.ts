import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  type Object3D,
} from 'three';
import { mesh, tint, type Paint } from '../kit';
import { geometryGrid } from '../shapes';
import { edgeWeight, outer, shellPoint, smooth, type Cut } from './beard-cuts';

/** One piece of the shell: the angles it covers and how it is coloured. */
export interface ShellPiece {
  from: number;
  to: number;
  color: Paint;
  skin: Paint;
  /** The skin shows through; the hair only covers a part of each vertex. */
  stubble: boolean;
}

/** A grid over the cheek-to-chin shell with a colour for every vertex. */
export function beardShell(head: Object3D, cut: Cut, piece: ShellPiece): void {
  const { from, to, color, skin, stubble } = piece;
  const columns = Math.ceil((to - from) * 18),
    rows = 20;
  const geo = geometryGrid(
    columns,
    rows,
    (u, v) => shellPoint(cut, from + (to - from) * u, v),
    false,
  );
  const colors = new Float32Array(geo.getAttribute('position').count * 3);
  const base = new Color(color),
    face = new Color(skin),
    paint = new Color();
  let index = 0;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= columns; i++) {
      const theta = from + ((to - from) * i) / columns;
      const grain =
        cut.ribs === 0 ? 0 : Math.cos(cut.ribs * theta + Math.sin(theta * 2.6) * (1 - v) * 1.35);
      const warmth = 0.91 + 0.11 * v + 0.063 * grain;
      if (stubble) {
        const density =
          (0.37 + 0.11 * Math.cos(theta * 2.3)) *
          smooth((1 - v) / 0.23) *
          edgeWeight(cut, Math.abs(theta));
        paint.copy(face).lerp(base, density);
      } else paint.copy(base).multiplyScalar(warmth);
      paint.toArray(colors, index);
      index += 3;
    }
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  mesh(head, geo, color);
}

// Fine stubble is one small mesh. A fixed integer sequence keeps skin detail
// stable when an avatar is recolored, reloaded or rotated.
export function stipple(head: Object3D, cut: Cut, color: Paint, skin: Paint): void {
  const coords: number[] = [],
    indices: number[] = [];
  let seed = 0x12bc71;
  const random = (): number => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 280; i++) {
    const theta = (random() * 2 - 1) * (cut.span - 0.065);
    const v = 0.08 + 0.83 * random();
    const middle = outer(cut, theta, v);
    const wide = 0.0016 + 0.0025 * random(),
      long = 0.0032 + 0.004 * random();
    const shift = 0.0038;
    const sn = Math.sin(theta),
      cs = Math.cos(theta),
      x = middle[0] + sn * shift,
      y = middle[1],
      z = middle[2] + cs * shift;
    const k = coords.length / 3;
    coords.push(
      x - cs * wide,
      y,
      z + sn * wide,
      x,
      y - long,
      z,
      x + cs * wide,
      y + 0.001,
      z - sn * wide,
      x + 0.001,
      y + long,
      z,
    );
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(coords, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  mesh(head, geo, tint(skin, color, 0.7));
}
