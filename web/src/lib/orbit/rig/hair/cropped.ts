import { BufferAttribute, Color, type Object3D } from 'three';
import { PI, TAU, mesh, pale, tint, type Paint, type Vec3 } from '../kit';
import { geometryGrid } from '../shapes';
import { lock, scalpLock } from './locks';
import { mix, smooth } from './math';
import { shortSides } from './pieces';
import { cap, rowPoint, scalp } from './scalp';

/** A close-cropped head with a fade toward the neck. */
export function buzz(parent: Object3D, c: Paint): void {
  const geom = cap(parent, c, {
    front: 0.946,
    back: 0.39,
    temple: 0.24,
    lift: 0.025,
    pad: 0.016,
    waves: 0.002,
    edge: 0.003,
  }).geometry;
  const pos = geom.getAttribute('position'),
    colors = new Float32Array(pos.count * 3);
  const base = new Color(c),
    fade = base.clone().lerp(new Color('#a89883'), 0.14);
  const paint = new Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      noise = Math.sin(x * 74 + z * 61) * Math.cos(y * 68 - z * 43);
    const fall = (1 - smooth(0.51, 1.08, y)) * (1 - 0.46 * Math.max(0, z));
    paint
      .copy(base)
      .lerp(fade, fall * 0.86)
      .multiplyScalar(0.98 + 0.035 * noise)
      .toArray(colors, i * 3);
  }
  geom.setAttribute('color', new BufferAttribute(colors, 3));
}

/** The French crop: short sides, a textured top and a fringe. */
export function french(parent: Object3D, c: Paint): void {
  shortSides(parent, c);
  cap(parent, c, { front: 0.995, back: 0.67, temple: 0.075, lift: 0.096, pad: 0.031, edge: 0.012 });
  for (let i = 0; i < 9; i++) {
    const a = (i - 4) * 0.213;
    scalpLock(
      parent,
      i % 3 === 1 ? pale(c, 0.017) : c,
      a - 0.22,
      a,
      0.18,
      1.235 + 0.042 * Math.sin(i * 1.6),
      0.121,
      0.04,
      { lift: 0.109, pad: 0.035, curve: 0.1 },
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = 1.21 + i * 0.54;
    scalpLock(parent, c, a - 0.18, a, 0.44, 1.54 + 0.07 * Math.sin(i), 0.103, 0.038, {
      lift: 0.077,
      pad: 0.031,
    });
  }
}

/** The asymmetric pixie: locks swept across the top from one side. */
export function pixie(parent: Object3D, c: Paint): void {
  shortSides(parent, c);
  for (let i = 0; i < 8; i++) {
    const f = i / 7;
    const pts = [
      scalp(0.68 + 0.75 * f, 0.27 + 0.12 * f, 0.09, 0.037),
      scalp(0.47 + 0.5 * f, 0.42, 0.135, 0.063),
      scalp(0.07 + 0.53 * f, 0.76, 0.142, 0.075),
      scalp(-0.35 + 0.43 * f, 1.01, 0.12, 0.072),
      scalp(-0.8 + 0.53 * f, 1.26 + 0.22 * f, 0.093, 0.066),
      scalp(-1.04 + 0.54 * f, 1.5 - 0.29 * f, 0.06, 0.043),
    ];
    lock(parent, i % 3 === 1 ? pale(c, 0.021) : c, pts, 0.134 - 0.028 * f, 0.067);
  }
  for (let i = 0; i < 11; i++) {
    const a = 1.12 + i * 0.386;
    scalpLock(parent, c, a + 0.37, a, 0.35, 1.63 + 0.22 * Math.cos(a + 1.1), 0.128, 0.052, {
      lift: 0.073,
      pad: 0.045,
      curve: -0.12,
    });
  }
}

/** The rockabilly quiff: a roll of hair swept up and back over the forehead. */
export function quiff(parent: Object3D, c: Paint): void {
  shortSides(parent, c);
  for (let i = 0; i < 9; i++) {
    const f = (i - 4) / 4,
      x = f * 0.476,
      arc = 1 - f * f;
    const pts: Vec3[] = [
      [x * 1.1, 0.92 + arc * 0.088, 0.408 + arc * 0.139],
      [x * 1.08, 1.147 + arc * 0.098, 0.409 + arc * 0.176],
      [x * 0.98 + 0.067, 1.356 + arc * 0.133, 0.32 + arc * 0.105],
      [x * 0.89 + 0.094, 1.382 + arc * 0.146, 0.115],
      [x * 0.75 + 0.06, 1.288 + arc * 0.107, -0.153],
      [x * 0.57, 1.203, -0.411],
    ];
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.018) : c,
      pts,
      [0.019, 0.1, 0.122, 0.119, 0.081, 0.006],
      [0.018, 0.075, 0.092, 0.077, 0.044, 0.004],
    );
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      scalpLock(parent, c, s * (1.15 + i * 0.29), s * (2.12 + i * 0.23), 0.67, 1.83, 0.084, 0.031, {
        lift: 0.052,
        pad: 0.03,
        curve: s * 0.17,
      });
    }
}

/** The crest of the liberty hawk: a ridge along the middle of the head and spikes on it. */
function hawkSpikes(parent: Object3D, c: Paint): void {
  for (let j = 0; j < 8; j++) {
    const a = j / 7,
      phi = mix(1.04, -1.77, a);
    const base = rowPoint(0, phi, 0.052, 0.032);
    const h = 0.265 + 0.228 * Math.sin(PI * (a + 0.13)),
      x = 0.035 * Math.cos(j * 2.35);
    const dy = Math.cos(phi),
      dz = Math.sin(phi);
    const pts: Vec3[] = [
      [0, base[1] - 0.033 * dy, base[2] - 0.029 * dz],
      [x * 0.33, base[1] + 0.103 * dy + 0.025, base[2] + 0.075 * dz],
      [x * 0.8, base[1] + h * 0.67 * dy + 0.055, base[2] + h * 0.55 * dz - 0.044],
      [x + 0.043, base[1] + h * dy + 0.087, base[2] + h * 0.83 * dz - 0.127],
    ];
    // Using lateral out makes each crest section broad in profile and slim head-on.
    lock(
      parent,
      j % 3 === 1 ? pale(c, 0.034) : c,
      pts,
      [0.078, 0.121, 0.095, 0.002],
      [0.114, 0.143, 0.084, 0.002],
      { out: [1, 0, 0], sides: 9, steps: 12 },
    );
  }
}

export function hawk(parent: Object3D, c: Paint): void {
  shortSides(parent, tint(c, '#463b44', 0.66));
  const keel = geometryGrid(15, 26, (u, v) => {
    const phi = mix(1.22, -1.92, v),
      a = TAU * u;
    const halfway = Math.sin(v * PI);
    const base = rowPoint(0, phi, 0.048, 0.026);
    const thickness = 0.091 * Math.pow(halfway, 0.55) + 0.004;
    const ridge = 0.165 * Math.pow(halfway, 0.6) * (0.88 + 0.12 * Math.cos(8 * PI * v));
    return [
      thickness * Math.cos(a),
      base[1] + ridge * Math.cos(phi) * (1 + Math.sin(a)),
      base[2] + ridge * Math.sin(phi) * (1 + Math.sin(a)),
    ];
  });
  mesh(parent, keel, c);
  hawkSpikes(parent, c);
}
