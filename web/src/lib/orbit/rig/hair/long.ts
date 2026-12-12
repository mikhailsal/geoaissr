import type { Object3D } from 'three';
import { TAU, mesh, pale, type Paint, type Vec3 } from '../kit';
import { geometryGrid } from '../shapes';
import { lock, scalpLock } from './locks';
import { mantle, mantleShape } from './mantle';
import { mix } from './math';
import { curtainFringe, fringe, shortSides } from './pieces';
import { cap, scalp } from './scalp';

export function curtains(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.014, back: 0.335, temple: 0.087, lift: 0.096 });
  curtainFringe(parent, c);
  for (let i = 0; i < 14; i++) {
    const a = 1.03 + (i * (TAU - 2.06)) / 13,
      s = Math.sin(a);
    scalpLock(
      parent,
      i % 4 === 2 ? pale(c, 0.016) : c,
      a - 0.18,
      a + 0.14,
      0.31,
      1.82 + 0.22 * Math.abs(s),
      0.133,
      0.057,
      { lift: 0.09, pad: 0.048, curve: 0.16 * s },
    );
  }
}

/** The mermaid waves: a long wavy mantle with a lock falling over each shoulder. */
export function waves(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.065, back: 0.35, temple: 0.11, lift: 0.112, pad: 0.036 });
  mantle(parent, c, {
    border: 0.86,
    end: -0.65,
    amount: 0.2,
    width: 0.065,
    wave: 0.235,
    drop: 0.052,
    count: 16,
  });
  curtainFringe(parent, c);
  for (const s of [-1, 1]) {
    const path: Vec3[] = [
      [s * 0.31, 1.235, 0.366],
      [s * 0.531, 0.977, 0.455],
      [s * 0.636, 0.726, 0.363],
      [s * 0.588, 0.429, 0.395],
      [s * 0.678, 0.121, 0.322],
      [s * 0.659, -0.19, 0.279],
      [s * 0.555, -0.404, 0.281],
    ];
    lock(
      parent,
      pale(c, 0.02),
      path,
      [0.024, 0.113, 0.128, 0.137, 0.119, 0.085, 0.007],
      [0.018, 0.062, 0.073, 0.074, 0.072, 0.05, 0.004],
      { out: [s * 0.66, 0, 0.78], steps: 25 },
    );
  }
}

/** The detached, blunt cheek-length panels give the hime its double hem. */
function himePanels(parent: Object3D, c: Paint): void {
  for (const s of [-1, 1]) {
    const panel = geometryGrid(
      17,
      12,
      (u, v) => {
        const a = s > 0 ? 0.74 + 0.48 * u : -1.22 + 0.48 * u,
          p = mantleShape(a, v, { end: 0.196, amount: 0.018, width: -0.015, wave: 0.012, drop: 0 });
        p[0] += 0.035 * Math.sin(a);
        p[2] += 0.075 * Math.cos(a);
        return p;
      },
      false,
    );
    mesh(parent, panel, pale(c, 0.018));
  }
}

export function hime(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 0.897, back: 0.32, temple: 0.06, lift: 0.055, pad: 0.038, edge: 0.002 });
  mantle(parent, c, {
    border: 0.83,
    end: -0.64,
    amount: 0.045,
    width: -0.008,
    wave: 0.033,
    drop: 0.003,
    blunt: true,
    count: 13,
  });
  himePanels(parent, c);
  const bangs = geometryGrid(
    35,
    12,
    (u, v) => {
      const a = (u - 0.5) * 1.75,
        theta = mix(1.21 + 0.009 * Math.cos(a * 9), 0.37, v);
      return scalp(a, theta, 0.058, 0.06 + 0.008 * Math.cos(a * 10));
    },
    false,
  );
  mesh(parent, bangs, c);
}

/** The feathered shag: a mantle, a fringe and locks that flick out at the ends. */
export function shag(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 0.99, back: 0.35, lift: 0.12, pad: 0.035 });
  mantle(parent, c, {
    border: 1.03,
    end: -0.215,
    amount: 0.23,
    width: 0.008,
    wave: 0.19,
    drop: 0.07,
    count: 15,
  });
  fringe(parent, c, { count: 7, depth: 0.067, long: true });
  for (let i = 0; i < 15; i++) {
    const a = 0.9 + (i * (TAU - 1.8)) / 14,
      s = Math.sin(a),
      end = 0.22 + 0.18 * Math.cos(a * 2.6);
    const path: Vec3[] = [
      scalp(a - 0.25, 0.4, 0.13, 0.042),
      scalp(a - 0.11, 0.88, 0.12, 0.077),
      scalp(a, 1.36, 0.08, 0.073),
      [0.703 * s, 0.62, 0.585 * Math.cos(a) - 0.018],
      [0.742 * Math.sin(a + 0.08), end + 0.16, 0.626 * Math.cos(a + 0.08) - 0.018],
      [0.775 * Math.sin(a + 0.13), end + 0.08, 0.638 * Math.cos(a + 0.13) - 0.01],
    ];
    lock(parent, i % 3 === 0 ? pale(c, 0.031) : c, path, 0.124, 0.06);
  }
}

export function mullet(parent: Object3D, c: Paint): void {
  shortSides(parent, c);
  mantle(parent, c, {
    border: 1.83,
    end: -0.53,
    amount: 0.26,
    width: -0.075,
    wave: 0.18,
    drop: 0,
    count: 10,
  });
  cap(parent, c, { front: 1.04, back: 0.62, temple: 0.11, lift: 0.077, pad: 0.026 });
  for (let i = 0; i < 10; i++) {
    const a = (i - 4.5) * 0.229,
      lean = 0.11 + 0.071 * Math.sin(i * 1.71);
    const points = [
      scalp(a - 0.53, 0.27, 0.115, 0.049),
      scalp(a - 0.46, 0.49, 0.122 + 0.018 * Math.sin(i), 0.073),
      scalp(a - 0.25, 0.72, 0.098, 0.089),
      scalp(a + lean, 0.92, 0.099, 0.085),
      scalp(a + lean + 0.085, 1.06 + 0.075 * Math.sin(i * 1.67), 0.078, 0.068),
      scalp(a + lean + 0.16, 1.18 + 0.073 * Math.sin(i * 1.47), 0.073, 0.047),
    ];
    lock(parent, i % 3 === 1 ? pale(c, 0.026) : c, points, 0.117, 0.053);
  }
}
