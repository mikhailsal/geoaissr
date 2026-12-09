import { Vector3, type Object3D } from 'three';
import { PI, TAU, at, dark, oval, pale, type Paint, type Vec3 } from '../kit';
import { cord } from '../shapes';
import { braid } from './braid';
import { lock, scalpLock, ribbon, trim } from './locks';
import { mix, smooth, toVec3 } from './math';
import { combBack } from './pieces';
import { rosette } from './rosette';
import { cap, rowPoint, scalp } from './scalp';

const cloudCenter: Vec3 = [0, 1.03, -0.057];

/** Tiny intersecting curl ridges drawn along the afro's surface. Their roots share the shell. */
function cloudCurls(parent: Object3D, c: Paint): void {
  for (let j = 0; j < 3; j++) {
    const count = at([25, 20, 11], j);
    for (let i = 0; i < count; i++) {
      const a = (TAU * (i + 0.42 * j)) / count;
      const theta = at([1.99 - 0.33 * Math.cos(a), 1.41, 0.78], j) + 0.047 * Math.sin(i * 2.5);
      const path: Vec3[] = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6,
          phase = (0.06 + 1.33 * t) * PI,
          az = a + 0.085 * Math.cos(phase),
          th = theta + 0.1 * Math.sin(phase);
        const x = Math.sin(th) * Math.sin(az),
          y = Math.cos(th),
          z = Math.sin(th) * Math.cos(az);
        const noise =
          (Math.sin(8 * x + 2.1 * z) * Math.cos(8 * y - 3.3 * z) +
            0.63 * Math.cos(10 * z - 0.7 * x) * Math.sin(8 * y + 2.4 * x)) /
          1.63;
        const r = 1 + 0.108 * noise;
        path.push([0.861 * x * r, 1.03 + 0.612 * y * r, -0.057 + 0.679 * z * r]);
      }
      lock(
        parent,
        i % 4 === 0 ? pale(c, 0.019) : c,
        path,
        [0.01, 0.032, 0.04, 0.03, 0.006],
        [0.007, 0.021, 0.027, 0.021, 0.004],
        { center: cloudCenter, sides: 6, steps: 8 },
      );
    }
  }
}

/** The cloud afro: a bumpy ball of hair with curl ridges drawn on it. */
export function cloud(parent: Object3D, c: Paint): void {
  cap(parent, dark(c, 0.08), { front: 1.02, back: 0.39, temple: 0.09, lift: 0.04 });
  rosette(parent, c, cloudCenter, [0.861, 0.612, 0.679], {
    lower: (a) => 2.14 - 0.37 * Math.cos(a) + 0.023 * Math.sin(7 * a),
    texture: 0.108,
    frequency: 8,
  });
  cloudCurls(parent, c);
}

/** A curl that coils off the scalp at angle `a`, height `t`, in a ring of curls. */
function coilPath(a: number, t: number, rad: number): { path: Vec3[]; normal: Vector3 } {
  const p = scalp(a, t, 0.108, 0.079),
    path: Vec3[] = [];
  const normal = new Vector3(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a));
  const h = new Vector3(Math.cos(a), 0, -Math.sin(a));
  const v = new Vector3().crossVectors(normal, h);
  for (let k = 0; k <= 13; k++) {
    const q = k / 13,
      angle = (0.2 + q * 2.42) * PI,
      rr = rad * (1 - 0.47 * q);
    const point = new Vector3(...p)
      .addScaledVector(h, rr * Math.cos(angle))
      .addScaledVector(v, rr * Math.sin(angle))
      .addScaledVector(normal, 0.034 + 0.032 * q);
    path.push(toVec3(point));
  }
  return { path, normal };
}

/** The coil halo: two rings of curls around the crown. */
export function curlsRing(parent: Object3D, c: Paint): void {
  cap(parent, dark(c, 0.08), { front: 1.01, back: 0.415, temple: 0.08, lift: 0.119, pad: 0.052 });
  for (let j = 0; j < 2; j++) {
    const n = j === 0 ? 17 : 11;
    for (let i = 0; i < n; i++) {
      const a = (TAU * (i + 0.43 * j)) / n,
        t = j === 0 ? 1.51 - 0.46 * Math.cos(a) : 0.69 + 0.06 * Math.sin(3 * a);
      const { path, normal } = coilPath(a, t, 0.098 + 0.021 * (1 + Math.sin(i * 6.72 + j)));
      lock(
        parent,
        i % 3 === 0 ? pale(c, 0.024) : c,
        path,
        [0.031, 0.047, 0.047, 0.043, 0.037, 0.019],
        [0.03, 0.045, 0.047, 0.043, 0.038, 0.019],
        { out: toVec3(normal), sides: 7, steps: 21 },
      );
    }
  }
}

export function cornrows(parent: Object3D, c: Paint): void {
  cap(parent, pale(c, 0.047), {
    front: 0.928,
    back: 0.437,
    temple: 0.13,
    lift: 0.027,
    pad: 0.02,
    edge: 0.005,
    waves: 0.002,
  });
  for (let row = -4; row <= 4; row++) {
    const q = row * 0.199,
      start = 1.095 - 0.09 * Math.abs(q),
      end = -1.785 + 0.09 * Math.abs(q);
    const path: Vec3[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      path.push(
        rowPoint(
          q * (0.98 - 0.21 * t) + 0.035 * Math.sin(t * PI * 1.2),
          mix(start, end, t),
          0.06,
          0.042,
        ),
      );
    }
    // Raised, interlocking plaits and narrow partings follow the skull.
    braid(parent, c, path, { width: 0.047, depth: 0.071, turns: 6.2, taper: 0.79, out: [1, 0, 0] });
    if (row % 2 === 0) {
      const tip = at(path, path.length - 1);
      const tail: Vec3 = [tip[0] * 0.9, 0.259 + 0.06 * Math.abs(q), tip[2] - 0.032];
      cord(parent, [tip, [tip[0], 0.44, tip[2] - 0.047], tail], [0.025, 0.039, 0.019], c, {
        sides: 7,
        steps: 8,
      });
    }
  }
}

/** The path of one shoulder loc, from the scalp to its tip. */
function locPath(i: number, a: number): { path: Vec3[]; width: number; end: Vec3 } {
  const s = Math.sin(a),
    f = Math.cos(a);
  const front = smooth(0.43, 0.99, f),
    lengthEnd = -0.43 + 0.19 * Math.sin(i * 2.17) + 1.33 * front;
  const az = a + 0.055 * Math.sin(i),
    width = 0.062 + 0.014 * (0.5 + 0.5 * Math.sin(i * 3.71));
  const p0 = scalp(a + 0.31, 0.35 + 0.055 * Math.sin(i), 0.136, 0.087);
  const p1 = scalp(a + 0.15, 0.77, 0.12, 0.089),
    p2 = scalp(a, 1.12, 0.102, 0.087);
  const x = 0.69 * Math.sin(az),
    z = 0.584 * Math.cos(az) - 0.012;
  const transitions: Vec3[] = [
    p0,
    p1,
    p2,
    [x, 0.801 + 0.17 * front, z + 0.014],
    [x + 0.028 * Math.sin(i), mix(0.768, lengthEnd, 0.51), z - 0.025 + 0.041 * Math.sin(i * 2.3)],
    [x + 0.041 * s + 0.061 * Math.cos(i * 2.1), lengthEnd + 0.07, z - 0.055 + 0.032 * Math.cos(i)],
    [x + 0.046 * s + 0.058 * Math.cos(i * 2.1), lengthEnd, z - 0.055 + 0.041 * Math.cos(i)],
  ];
  // Front locs fall sideways into the temples instead of curling across the eyes.
  if (front > 0.58) {
    const side = s < 0 ? -1 : 1;
    transitions[3] = [x + 0.03 * side, 0.973 + 0.058 * front, z + 0.018];
    transitions[4] = [x + 0.052 * side, 0.929 + 0.028 * front, z + 0.025];
    transitions[5] = [x + 0.061 * side, 0.891 + 0.018 * Math.cos(i), z + 0.022];
    transitions[6] = [x + 0.065 * side, 0.856 + 0.023 * Math.cos(i), z + 0.013];
  }
  return { path: transitions, width, end: at(transitions, 5) };
}

export function locs(parent: Object3D, c: Paint): void {
  cap(parent, dark(c, 0.11), { front: 0.987, back: 0.406, temple: 0.084, lift: 0.1, pad: 0.033 });
  for (let i = 0; i < 21; i++) {
    const a = (TAU * (i + 0.12)) / 21,
      s = Math.sin(a),
      f = Math.cos(a);
    const { path, width, end } = locPath(i, a);
    const tone = i % 4 === 1 ? pale(c, 0.02) : c;
    lock(
      parent,
      tone,
      path,
      [width * 0.6, width, width * 1.1, width, width * 0.91, width * 0.83, width * 0.15],
      [width * 0.59, width * 0.95, width, width * 0.99, width * 0.9, width * 0.8, width * 0.15],
      { out: [s, 0.15, f], sides: 8, steps: 21 },
    );
    if ([2, 5, 12, 18].includes(i)) {
      trim(
        cord(
          parent,
          [
            [end[0], end[1] - 0.02, end[2]],
            [end[0], end[1] + 0.004, end[2]],
            [end[0], end[1] + 0.037, end[2]],
          ],
          [width * 0.88, width * 0.99, width * 0.93],
          '#c59560',
          { out: [s, 0, f], sides: 9, steps: 5, surface: 'metal' },
        ),
      );
    }
  }
}

export function puffs(parent: Object3D, c: Paint): void {
  cap(parent, c, { front: 1.025, back: 0.398, temple: 0.132, lift: 0.048 });
  combBack(parent, c, { count: 13, top: 0.048 });
  for (const s of [-1, 1]) {
    ribbon(parent, [s * 0.51, 1.155, -0.108], [0.134, 0.138, 0.13], '#ca977b', [0, 0, s * 0.65]);
    const p: Vec3 = [s * 0.662, 1.315, -0.129];
    rosette(parent, c, p, [0.317, 0.302, 0.289], { texture: 0.14, frequency: 5 });
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      oval(
        parent,
        i % 3 === 0 ? pale(c, 0.018) : c,
        [p[0] + 0.278 * Math.cos(a), p[1] + 0.24 * Math.sin(a), p[2] + 0.057 * Math.cos(2 * a)],
        [0.098, 0.108, 0.101],
        [a, 0.2, 0],
        'soft',
        true,
      );
    }
    scalpLock(parent, c, s * 0.21, s * 0.93, 0.25, 1.39, 0.064, 0.039, { lift: 0.07, pad: 0.028 });
  }
}
