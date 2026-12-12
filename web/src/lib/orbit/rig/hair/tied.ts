import type { Object3D } from 'three';
import { PI, TAU, oval, pale, type Paint, type Vec3 } from '../kit';
import { cord } from '../shapes';
import { braid } from './braid';
import { lock, ribbon, scalpLock } from './locks';
import { mix } from './math';
import { combBack, curtainFringe, fringe } from './pieces';
import { cap, scalp } from './scalp';
import { tailVolume } from './tail-volume';

export function twinBraids(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.036, back: 0.428, temple: 0.124, lift: 0.057 });
  combBack(parent, c, { count: 11, top: 0.06 });
  curtainFringe(parent, c, true);
  for (const s of [-1, 1]) {
    const path: Vec3[] = [
      [s * 0.531, 0.842, -0.297],
      [s * 0.645, 0.608, -0.217],
      [s * 0.692, 0.385, -0.047],
      [s * 0.641, 0.134, 0.11],
      [s * 0.566, -0.112, 0.204],
      [s * 0.521, -0.369, 0.245],
    ];
    braid(parent, c, path, { width: 0.142, turns: 4.25, taper: 0.54 });
    ribbon(parent, [s * 0.521, -0.363, 0.245], [0.067, 0.033, 0.061], '#bd926d', [0, 0, s * 0.08]);
    lock(
      parent,
      c,
      [
        [s * 0.519, -0.374, 0.245],
        [s * 0.511, -0.446, 0.242],
        [s * 0.506, -0.51, 0.255],
        [s * 0.548, -0.584, 0.281],
      ],
      [0.04, 0.071, 0.047, 0.004],
      [0.032, 0.046, 0.033, 0.003],
      { out: [s * 0.44, 0, 1], steps: 12 },
    );
  }
}

/** The braided crown: a plait that circles the head. */
export function circlet(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.02, back: 0.406, temple: 0.08, lift: 0.073 });
  combBack(parent, c, { count: 13 });
  const path: Vec3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = -PI / 2 + (TAU * i) / 24;
    const theta = 1.49 - 0.46 * Math.cos(a) - 0.068 * Math.sin(a);
    path.push(scalp(a, theta, 0.077, 0.083));
  }
  braid(parent, c, path, { width: 0.119, depth: 0.128, turns: 12.5, taper: 0.99, out: [0, 1, 0] });
  oval(parent, c, [-0.18, 0.393, -0.494], [0.268, 0.175, 0.162], [0.02, 0, -0.14]);
  for (const s of [-1, 1]) {
    scalpLock(parent, pale(c, 0.018), s * 0.73, s * 1.2, 0.55, 1.71, 0.059, 0.039, {
      lift: 0.073,
      pad: 0.036,
    });
  }
}

/** The high ponytail. */
export function pony(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.014, back: 0.418, temple: 0.103, lift: 0.072 });
  combBack(parent, c);
  const anchor: Vec3 = [0.03, 1.271, -0.389];
  ribbon(parent, anchor, [0.166, 0.142, 0.141], '#c58a60', [0.49, 0, 0.08]);
  tailVolume(
    parent,
    c,
    [
      anchor,
      [0.136, 1.449, -0.49],
      [0.255, 1.427, -0.674],
      [0.307, 1.138, -0.79],
      [0.328, 0.779, -0.777],
      [0.315, 0.429, -0.704],
      [0.213, 0.114, -0.629],
      [0.051, -0.119, -0.713],
    ],
    0.199,
    0.143,
    { sweep: 0.48 },
  );
  scalpLock(parent, pale(c, 0.019), -0.16, -0.99, 0.23, 1.57, 0.111, 0.061, {
    curve: 0.21,
    lift: 0.083,
    pad: 0.044,
  });
}

/** Each puff of the bubble ponytail: a ball with a highlight lock on it. */
function bubblePuffs(parent: Object3D, c: Paint): void {
  const puff: readonly (readonly [number, number, number, number, number, number, number])[] = [
    [0.404, 1.328, -0.338, 0.154, 0.152, 0.138, 0.41],
    [0.652, 1.32, -0.492, 0.209, 0.184, 0.165, 0.72],
    [0.822, 0.997, -0.57, 0.185, 0.219, 0.16, 0.25],
    [0.857, 0.593, -0.575, 0.141, 0.192, 0.129, -0.11],
    [0.781, 0.287, -0.607, 0.087, 0.128, 0.093, -0.23],
  ];
  for (const [x, y, z, rx, ry, rz, a] of puff) {
    oval(parent, c, [x, y, z], [rx, ry, rz], [0.04, 0, -a]);
    const pts: Vec3[] = [
      [x - rx * 0.41, y + ry * 0.75, z + rz * 0.52],
      [x - rx * 0.5, y, z + rz * 0.79],
      [x - rx * 0.21, y - ry * 0.73, z + rz * 0.6],
    ];
    lock(parent, pale(c, 0.028), pts, [0.004, 0.024, 0.003], [0.003, 0.013, 0.002], {
      out: [0.1, 0, 1],
      steps: 9,
    });
  }
}

export function bubble(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.01, back: 0.415, temple: 0.086, lift: 0.083 });
  combBack(parent, c);
  curtainFringe(parent, c, true);
  const spine: Vec3[] = [
    [0.404, 1.328, -0.338],
    [0.652, 1.32, -0.492],
    [0.822, 0.997, -0.57],
    [0.857, 0.593, -0.575],
    [0.781, 0.287, -0.607],
  ];
  cord(parent, spine, [0.071, 0.087, 0.089, 0.071, 0.034], c, {
    sides: 8,
    steps: 17,
    out: [0, 0, 1],
  });
  bubblePuffs(parent, c);
  const bands: readonly (readonly [number, number, number, number, number, number, number])[] = [
    [0.495, 1.355, -0.4, 0.1, 0.035, 0.1, 0.68],
    [0.767, 1.183, -0.535, 0.105, 0.031, 0.099, 0.38],
    [0.852, 0.803, -0.572, 0.084, 0.032, 0.078, 0.02],
    [0.826, 0.422, -0.595, 0.066, 0.027, 0.061, -0.16],
  ];
  for (const [x, y, z, rx, ry, rz, a] of bands)
    ribbon(parent, [x, y, z], [rx, ry, rz], '#cdb98d', [0, 0, -a]);
}

export function pigtails(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.0, back: 0.407, temple: 0.077, lift: 0.061 });
  fringe(parent, c, { count: 7, part: 0.07, depth: 0.053 });
  for (const s of [-1, 1]) {
    const base: Vec3 = [s * 0.514, 1.2, -0.228];
    ribbon(parent, base, [0.131, 0.091, 0.105], '#bb8b83', [0, 0, s * 0.69]);
    tailVolume(
      parent,
      c,
      [
        base,
        [s * 0.773, 1.315, -0.316],
        [s * 0.874, 1.191, -0.354],
        [s * 0.947, 0.94, -0.327],
        [s * 0.946, 0.646, -0.282],
        [s * 0.868, 0.34, -0.252],
        [s * 0.724, 0.164, -0.306],
      ],
      0.141,
      0.128,
      { sweep: s * 0.41, out: [s * 0.7, 0, 1] },
    );
  }
}

/** The topknot: a ball of hair on the crown with seven locks wound around it. */
export function knot(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.026, back: 0.424, temple: 0.13, lift: 0.056 });
  combBack(parent, c, { count: 14, top: 0.055 });
  const p: Vec3 = [0.024, 1.425, -0.1];
  ribbon(parent, [0.026, 1.311, -0.091], [0.196, 0.057, 0.174], '#ad8570');
  oval(parent, c, p, [0.257, 0.211, 0.218], [0.12, 0, -0.13]);
  for (let i = 0; i < 7; i++) {
    const pts: Vec3[] = [];
    for (let j = 0; j <= 9; j++) {
      const t = j / 9,
        b = -0.72 * PI + t * 1.39 * PI,
        a = (i * TAU) / 7 + 0.99 * t;
      pts.push([
        p[0] + 0.253 * Math.cos(b) * Math.sin(a),
        p[1] + 0.2 * Math.sin(b),
        p[2] + 0.214 * Math.cos(b) * Math.cos(a),
      ]);
    }
    lock(parent, i % 3 === 0 ? pale(c, 0.022) : c, pts, 0.052, 0.039, {
      center: p,
      sides: 7,
      steps: 15,
    });
  }
  scalpLock(parent, c, 0.36, 0.94, 0.29, 1.57, 0.061, 0.037, { lift: 0.077, pad: 0.041 });
  scalpLock(parent, c, -0.51, -1.19, 0.51, 1.67, 0.047, 0.031, { lift: 0.061, pad: 0.043 });
}

export function victory(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.078, back: 0.345, temple: 0.098, lift: 0.064, pad: 0.025 });
  for (const s of [-1, 1]) {
    const pts: Vec3[] = [],
      center: Vec3 = [s * 0.327, 1.155, 0.303];
    for (let i = 0; i <= 19; i++) {
      const t = i / 19,
        a = mix(-0.83, 1.84, t) * PI,
        rad = mix(0.236, 0.052, t);
      pts.push([
        center[0] + s * rad * Math.cos(a),
        center[1] + rad * Math.sin(a),
        center[2] + 0.135 * Math.sin(t * 1.2) + 0.052 * Math.cos(a),
      ]);
    }
    lock(
      parent,
      c,
      pts,
      [0.035, 0.112, 0.107, 0.082, 0.066, 0.02],
      [0.025, 0.13, 0.119, 0.087, 0.061, 0.014],
      { out: [0, 0, 1], sides: 10, steps: 33 },
    );
    scalpLock(parent, pale(c, 0.018), s * 0.36, s * 1.61, 0.35, 1.89, 0.133, 0.067, {
      lift: 0.081,
      pad: 0.061,
      curve: s * 0.23,
    });
    const back: Vec3 = [s * 0.31, 0.405, -0.45];
    oval(parent, c, back, [0.223, 0.132, 0.164], [0.28, s * 0.36, s * 0.48]);
  }
}

/** The low chignon: locks combed to the nape and wound into a bun. */
export function chignon(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.067, back: 0.402, temple: 0.088, lift: 0.042, pad: 0.021 });
  for (let i = 0; i < 16; i++) {
    const a = ((i / 15) * 2 - 1) * 2.81;
    const path: Vec3[] = [
      scalp(a * 0.62, 0.19, 0.063, 0.032),
      scalp(a * 0.92, 0.72, 0.064, 0.039),
      scalp(a * 1.07, 1.14, 0.054, 0.044),
      scalp(a < 0 ? mix(a, -2.78, 0.5) : mix(a, 2.78, 0.5), 1.67, 0.046, 0.034),
      [0.14, 0.417, -0.545],
    ];
    lock(
      parent,
      i % 4 === 0 ? pale(c, 0.021) : c,
      path,
      [0.014, 0.057, 0.067, 0.052, 0.01],
      [0.009, 0.023, 0.029, 0.024, 0.008],
      { steps: 18, sides: 7 },
    );
  }
  const ctr: Vec3 = [0.264, 0.403, -0.558];
  oval(parent, c, ctr, [0.265, 0.18, 0.189], [0.19, 0.31, -0.21]);
  const coil: Vec3[] = [];
  for (let i = 0; i <= 21; i++) {
    const t = i / 21,
      a = t * TAU * 1.65 - 0.35,
      rad = 0.233 - 0.166 * t;
    coil.push([
      ctr[0] + rad * Math.cos(a),
      ctr[1] + 0.71 * rad * Math.sin(a),
      ctr[2] - 0.128 - 0.019 * t,
    ]);
  }
  lock(
    parent,
    pale(c, 0.021),
    coil,
    [0.028, 0.071, 0.064, 0.04, 0.009],
    [0.02, 0.047, 0.039, 0.029, 0.008],
    { out: [0, 0, -1], steps: 27 },
  );
  for (const s of [-1, 1])
    scalpLock(parent, c, s * 0.19, s * 0.93, 0.3, 1.4, 0.083, 0.041, {
      lift: 0.062,
      pad: 0.03,
      curve: -s * 0.21,
    });
}
