import {
  THREE,
  PI,
  TAU,
  mesh,
  oval,
  strand,
  cord,
  geometryGrid,
  signedPow,
  faceSection,
  tint,
  dark,
  pale,
} from './model-kit.js';

export const extraHairs = [
  { id: 'pixie', name: 'Asymmetric pixie', color: '#aa7291' },
  { id: 'cornrows', name: 'Cornrows', color: '#483029' },
  { id: 'longwaves', name: 'Mermaid waves', color: '#a46353' },
  { id: 'afro', name: 'Cloud afro', color: '#483029' },
  { id: 'curtains', name: 'Curtain part', color: '#d3a467' },
  { id: 'ponytail', name: 'High ponytail', color: '#734832' },
  { id: 'buzz', name: 'Buzz fade', color: '#39303e' },
  { id: 'twinbraids', name: 'Twin braids', color: '#a16b46' },
  { id: 'mohawk', name: 'Liberty hawk', color: '#ab6987' },
  { id: 'hime', name: 'Hime cut', color: '#39303e' },
  { id: 'locs', name: 'Shoulder locs', color: '#69503c' },
  { id: 'puffs', name: 'Afro puffs', color: '#4f3430' },
  { id: 'quiff', name: 'Rockabilly quiff', color: '#583c36' },
  { id: 'crown', name: 'Braided crown', color: '#c99563' },
  { id: 'shag', name: 'Feathered shag', color: '#aa7766' },
  { id: 'bubble', name: 'Bubble ponytail', color: '#a18cb2' },
  { id: 'crop', name: 'French crop', color: '#724c40' },
  { id: 'coils', name: 'Coil halo', color: '#624235' },
  { id: 'pigtails', name: 'High pigtails', color: '#a86556' },
  { id: 'mullet', name: 'Modern mullet', color: '#b09372' },
  { id: 'topknot', name: 'Topknot', color: '#635050' },
  { id: 'victory', name: 'Victory rolls', color: '#b36e59' },
  { id: 'chignon', name: 'Low chignon', color: '#6f4736' },
  { id: 'bald', name: 'Clean shave', color: '#483029' },
];

const crownCenter = [0, 0.63, -0.02];
const clip = (value, low, high) => Math.min(high, Math.max(low, value));
function smooth(low, high, value) {
  const u = clip((value - low) / (high - low), 0, 1);
  return u * u * (3 - 2 * u);
}
const mix = (a, b, t) => a + (b - a) * t;

// Use the same skull surface for the hairline, fringe and crown.
function scalp(angle, theta, lift = 0.07, padding = 0.025) {
  const y = 0.63 + 0.664 * Math.cos(theta);
  const [, rx, rz, z] = faceSection(y);
  const round = Math.min(1, Math.sin(theta) * 4);
  return [
    (rx + round * padding) * signedPow(Math.sin(angle), 0.88),
    y + lift * Math.max(0, Math.cos(theta)),
    z + (rz + round * padding) * signedPow(Math.cos(angle), 0.88),
  ];
}
function cap(
  parent,
  c,
  {
    front = 0.97,
    back = 0.4,
    temple = 0.11,
    lift = 0.062,
    pad = 0.025,
    waves = 0.006,
    edge = 0.013,
    lean = 0,
  } = {},
) {
  const geom = geometryGrid(52, 20, (u, v) => {
    const a = u * TAU,
      cs = Math.cos(a),
      sn = Math.sin(a);
    const hairline =
      back +
      (front - back) * Math.pow((1 + cs) * 0.5, 2.35) +
      temple * Math.pow(Math.abs(sn), 5) +
      edge * (Math.sin(5 * a + 0.4) + 0.55 * Math.sin(8 * a));
    const end = Math.acos(clip((hairline - 0.63) / 0.664, -1, 1));
    const theta = end * (1 - v) + 0.003;
    const ribs = waves * (0.55 + 0.45 * Math.cos(a * 12 + theta * 1.4)) * Math.sin(theta);
    const p = scalp(a, theta, lift, pad + ribs);
    p[0] += lean * v * v;
    return p;
  });
  return mesh(parent, geom, c);
}
function lock(parent, c, points, width, depth, opts = {}) {
  const widths = Array.isArray(width)
    ? width
    : [0.015, width * 0.85, width, width * 0.79, width * 0.26, 0.003];
  const depths = Array.isArray(depth)
    ? depth
    : [0.012, depth * 0.85, depth, depth * 0.81, depth * 0.34, 0.002];
  return strand(parent, points, widths, depths, c, {
    center: opts.out ? undefined : opts.center || crownCenter,
    out: opts.out,
    sides: opts.sides || 9,
    steps: opts.steps || 18,
  });
}
function scalpLock(
  parent,
  c,
  a0,
  a1,
  t0,
  t1,
  width,
  depth,
  { lift = 0.08, pad = 0.042, curve = 0 } = {},
) {
  const pts = [];
  for (let i = 0; i <= 6; i++) {
    const f = i / 6;
    pts.push(scalp(mix(a0, a1, f) + curve * Math.sin(PI * f), mix(t0, t1, f), lift, pad));
  }
  lock(parent, c, pts, width, depth);
}
function trim(piece) {
  piece.userData.hairTrim = true;
  return piece;
}
function ribbon(parent, pos, radii, color = '#9a7257', rot = null) {
  return trim(oval(parent, color, pos, radii, rot, 'soft', true));
}
function shortSides(parent, c) {
  cap(parent, dark(c, 0.09), {
    front: 1.01,
    back: 0.46,
    temple: 0.22,
    lift: 0.035,
    pad: 0.018,
    edge: 0.008,
  });
}
function fringe(parent, c, { count = 7, part = 0, depth = 0.066, long = false } = {}) {
  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const a = u * 0.91 + part;
    const tip = long ? 1.18 + 0.24 * Math.abs(u) : 1.09 + 0.13 * Math.cos(i * 1.8);
    scalpLock(
      parent,
      i % 3 === 1 ? pale(c, 0.018) : c,
      a * 0.6 + 0.12,
      a,
      0.22 + 0.05 * Math.cos(i),
      tip,
      0.14 - 0.023 * Math.abs(u),
      depth,
      { lift: 0.08, pad: 0.064, curve: 0.13 },
    );
  }
}
function combBack(parent, c, { count = 11, top = 0.06 } = {}) {
  const back = new THREE.Vector3(0.025, 0.763, -0.646).normalize();
  for (let i = 0; i < count; i++) {
    const a = ((i / (count - 1)) * 2 - 1) * 2.83,
      t0 = 0.99 + 0.51 * (1 - Math.cos(a)) * 0.5;
    const from = new THREE.Vector3(
      Math.sin(t0) * Math.sin(a),
      Math.cos(t0),
      Math.sin(t0) * Math.cos(a),
    );
    const path = [];
    for (let j = 0; j <= 7; j++) {
      const f = j / 7,
        v = from.clone().lerp(back, f).normalize();
      path.push(scalp(Math.atan2(v.x, v.z), Math.acos(clip(v.y, -1, 1)), top + 0.008, 0.039));
    }
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.03) : c,
      path,
      [0.003, 0.023, 0.031, 0.025, 0.004],
      [0.002, 0.01, 0.014, 0.01, 0.002],
      { sides: 6, steps: 15 },
    );
  }
}
function curtainFringe(parent, c, short = false) {
  for (const s of [-1, 1]) {
    for (let n = 0; n < 3; n++) {
      const k = n * 0.15;
      const pts = [
        scalp(s * (0.19 + k), 0.13, 0.095, 0.041),
        [s * (0.135 + k * 0.3), 1.325 - n * 0.008, 0.267 + n * 0.03],
        [s * (0.28 + k * 0.42), 1.212 - n * 0.044, 0.467],
        [s * (0.47 + k * 0.19), 1.025 - n * 0.044, 0.488 - n * 0.005],
        [s * (0.564 + k * 0.23), short ? 0.842 : 0.702 + n * 0.047, 0.4 - n * 0.041],
        [s * (0.615 + k * 0.25), short ? 0.807 : 0.605 + n * 0.061, 0.297 - n * 0.032],
      ];
      lock(parent, n === 1 ? pale(c, 0.022) : c, pts, 0.133 - n * 0.017, 0.075 - n * 0.007);
    }
  }
}
function french(parent, c) {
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
function pixie(parent, c) {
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
function quiff(parent, c) {
  shortSides(parent, c);
  for (let i = 0; i < 9; i++) {
    const f = (i - 4) / 4,
      x = f * 0.476,
      arc = 1 - f * f;
    const pts = [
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
function curtains(parent, c) {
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
function buzz(parent, c) {
  const geom = cap(parent, c, {
    front: 0.946,
    back: 0.39,
    temple: 0.24,
    lift: 0.025,
    pad: 0.016,
    waves: 0.002,
    edge: 0.003,
  }).geometry;
  const pos = geom.attributes.position,
    colors = new Float32Array(pos.count * 3);
  const base = new THREE.Color(c),
    fade = base.clone().lerp(new THREE.Color('#a89883'), 0.14);
  const paint = new THREE.Color();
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
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function mantleShape(a, v, settings) {
  const { end, amount, width, wave, drop } = settings;
  const f = 1 - v,
    cs = Math.cos(a),
    sn = Math.sin(a);
  const hem = end + amount * (0.52 + 0.48 * Math.cos(7 * a + 0.6)) + 0.1 * Math.max(0, cs);
  const y = mix(hem, 1.02, v);
  const wavePhase = f * TAU * 1.19 + a * 0.79,
    ripple = wave * Math.sin(wavePhase) * Math.sin(PI * clip(v / 0.96, 0, 1));
  const wind = a + ripple * 0.57;
  const rx = 0.626 + 0.054 * Math.sin(PI * f) + f * width + ripple * 0.43;
  const rz = 0.512 + 0.06 * Math.sin(PI * f) + 0.04 * f + ripple * 0.31;
  const tuck = v < 0.052 ? 0.049 * (1 - v / 0.052) : 0;
  return [
    (rx - tuck) * signedPow(Math.sin(wind), 0.93) + sn * drop * f * f,
    y,
    -0.049 - 0.096 * f + (rz - tuck) * signedPow(Math.cos(wind), 0.93),
  ];
}
function mantle(parent, c, settings) {
  const border = settings.border,
    span = TAU - 2 * border;
  const shell = geometryGrid(52, 21, (u, v) => mantleShape(border + span * u, v, settings), false);
  mesh(parent, shell, dark(c, 0.08));
  // Looking up underneath a long cut reveals its inner surface; close the
  // back curtain and its side edges so the wearer can turn through 360°.
  const lining = (a, v) => {
    const p = mantleShape(a, v, settings);
    p[0] -= 0.047 * Math.sin(a);
    p[2] -= 0.046 * Math.cos(a);
    p[1] += 0.011 * (1 - v);
    return p;
  };
  const inner = geometryGrid(42, 15, (u, v) => lining(border + span * (1 - u), v), false);
  mesh(parent, inner, dark(c, 0.27));
  const hem = geometryGrid(
    48,
    2,
    (u, v) => {
      const a = border + span * u,
        inside = lining(a, 0),
        outside = mantleShape(a, 0, settings);
      return outside.map((x, k) => mix(inside[k], x, v));
    },
    false,
  );
  mesh(parent, hem, dark(c, 0.15));
  for (const side of [-1, 1]) {
    const a = side > 0 ? border : TAU - border;
    const edge = geometryGrid(
      2,
      16,
      (u, v) => {
        const f = side > 0 ? u : 1 - u,
          inside = lining(a, v),
          outside = mantleShape(a, v, settings);
        return outside.map((x, k) => mix(inside[k], x, f));
      },
      false,
    );
    mesh(parent, edge, c);
  }
  const count = settings.count || 15;
  for (let i = 0; i < count; i++) {
    const a = border + (span * i) / (count - 1),
      path = [];
    path.push(scalp(a - 0.12, 0.7, 0.09, 0.041));
    for (let j = 0; j <= 6; j++) {
      const v = 1 - j / 6,
        p = mantleShape(a, v, settings);
      p[0] += 0.023 * Math.sin(a);
      p[2] += 0.03 * Math.cos(a);
      if (j === 6) p[1] -= 0.027;
      path.push(p);
    }
    const width = settings.blunt ? 0.092 : 0.128;
    const widths = settings.blunt
      ? [0.019, width * 0.84, width, width, width * 0.88, 0.063, 0.011]
      : [0.016, width * 0.86, width, width * 0.96, width * 0.83, width * 0.46, 0.003];
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.028) : c,
      path,
      widths,
      [0.012, 0.034, 0.048, 0.055, 0.054, 0.032, 0.003],
      { out: [Math.sin(a), 0, Math.cos(a)], steps: 23 },
    );
  }
}
function waves(parent, c) {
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
    const path = [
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
function hime(parent, c) {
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
  // The detached, blunt cheek-length panels give the hime its double hem.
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
function shag(parent, c) {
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
    const path = [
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
function mullet(parent, c) {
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

function rosette(
  parent,
  c,
  center,
  radii,
  { lower = () => PI - 0.003, texture = 0.075, frequency = 7 } = {},
) {
  const g = geometryGrid(44, 24, (u, v) => {
    const a = u * TAU,
      t = (1 - v) * lower(a) + 0.002;
    const x = Math.sin(t) * Math.sin(a),
      y = Math.cos(t),
      z = Math.sin(t) * Math.cos(a);
    const bumps =
      (Math.sin(frequency * x + 2.1 * z) * Math.cos(frequency * y - 3.3 * z) +
        0.63 * Math.cos((frequency + 2) * z - 0.7 * x) * Math.sin(frequency * y + 2.4 * x)) /
      1.63;
    const growth = 1 + texture * bumps;
    return [
      center[0] + radii[0] * x * growth,
      center[1] + radii[1] * y * growth,
      center[2] + radii[2] * z * growth,
    ];
  });
  return mesh(parent, g, c);
}
function cloud(parent, c) {
  cap(parent, dark(c, 0.08), { front: 1.02, back: 0.39, temple: 0.09, lift: 0.04 });
  rosette(parent, c, [0, 1.03, -0.057], [0.861, 0.612, 0.679], {
    lower: (a) => 2.14 - 0.37 * Math.cos(a) + 0.023 * Math.sin(7 * a),
    texture: 0.108,
    frequency: 8,
  });
  // Draw tiny intersecting curl ridges directly along the surface. Their roots
  // share the shell and their tips soften its edge without separate ball shapes.
  const center = [0, 1.03, -0.057];
  for (let j = 0; j < 3; j++) {
    const count = [25, 20, 11][j];
    for (let i = 0; i < count; i++) {
      const a = (TAU * (i + 0.42 * j)) / count;
      const theta = [1.99 - 0.33 * Math.cos(a), 1.41, 0.78][j] + 0.047 * Math.sin(i * 2.5);
      const path = [];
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
        { center, sides: 6, steps: 8 },
      );
    }
  }
}
function curlsRing(parent, c) {
  cap(parent, dark(c, 0.08), { front: 1.01, back: 0.415, temple: 0.08, lift: 0.119, pad: 0.052 });
  for (let j = 0; j < 2; j++) {
    const n = j === 0 ? 17 : 11;
    for (let i = 0; i < n; i++) {
      const a = (TAU * (i + 0.43 * j)) / n,
        t = j === 0 ? 1.51 - 0.46 * Math.cos(a) : 0.69 + 0.06 * Math.sin(3 * a);
      const p = scalp(a, t, 0.108, 0.079),
        rad = 0.098 + 0.021 * (1 + Math.sin(i * 6.72 + j)),
        path = [];
      const normal = new THREE.Vector3(
        Math.sin(t) * Math.sin(a),
        Math.cos(t),
        Math.sin(t) * Math.cos(a),
      );
      const h = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const v = new THREE.Vector3().crossVectors(normal, h);
      for (let k = 0; k <= 13; k++) {
        const q = k / 13,
          angle = (0.2 + q * 2.42) * PI,
          rr = rad * (1 - 0.47 * q);
        const point = new THREE.Vector3(...p)
          .addScaledVector(h, rr * Math.cos(angle))
          .addScaledVector(v, rr * Math.sin(angle))
          .addScaledVector(normal, 0.034 + 0.032 * q);
        path.push(point.toArray());
      }
      lock(
        parent,
        i % 3 === 0 ? pale(c, 0.024) : c,
        path,
        [0.031, 0.047, 0.047, 0.043, 0.037, 0.019],
        [0.03, 0.045, 0.047, 0.043, 0.038, 0.019],
        { out: normal.toArray(), sides: 7, steps: 21 },
      );
    }
  }
}
function braid(
  parent,
  c,
  path,
  { width = 0.13, depth = width * 0.67, turns = 3.4, taper = 0.64, out = [0, 0, 1] } = {},
) {
  const spine = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const n = Math.ceil(turns * 8),
    axes = [],
    front = new THREE.Vector3(...out).normalize();
  let previous = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      dir = spine.getTangent(t).normalize();
    let right = new THREE.Vector3().crossVectors(front, dir);
    if (right.lengthSq() < 0.02) right = previous ? previous.clone() : new THREE.Vector3(1, 0, 0);
    right.addScaledVector(dir, -right.dot(dir)).normalize();
    if (previous && right.dot(previous) < 0) right.negate();
    const facing = new THREE.Vector3().crossVectors(dir, right).normalize();
    axes.push({ point: spine.getPoint(t), right, facing });
    previous = right;
  }
  for (let j = 0; j < 3; j++) {
    const points = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        { point, right, facing } = axes[i],
        a = t * TAU * turns + (j * TAU) / 3;
      const fall = mix(1, taper, t);
      points.push(
        point
          .clone()
          .addScaledVector(right, Math.sin(a) * width * 0.52 * fall)
          .addScaledVector(facing, Math.cos(a) * depth * 0.38 * fall)
          .toArray(),
      );
    }
    const thread = width * 0.48,
      end = thread * taper;
    lock(
      parent,
      j === 0 ? pale(c, 0.022) : j === 1 ? c : dark(c, 0.095),
      points,
      [thread * 0.65, thread, thread * 0.96, (thread + end) / 2, end, end * 0.66],
      [thread * 0.52, thread * 0.83, thread * 0.82, (thread + end) * 0.41, end * 0.8, end * 0.55],
      { out, sides: 6, steps: n + 2 },
    );
  }
}
function rowPoint(q, phi, lift, raise) {
  const free = Math.sqrt(Math.max(0, 1 - q * q));
  return scalp(
    Math.atan2(q, Math.sin(phi) * free),
    Math.acos(clip(Math.cos(phi) * free, -1, 1)),
    lift,
    raise,
  );
}
function cornrows(parent, c) {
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
    const path = [];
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
      const tip = path[path.length - 1];
      const end = [tip[0] * 0.9, 0.259 + 0.06 * Math.abs(q), tip[2] - 0.032];
      cord(parent, [tip, [tip[0], 0.44, tip[2] - 0.047], end], [0.025, 0.039, 0.019], c, {
        sides: 7,
        steps: 8,
      });
    }
  }
}
function locs(parent, c) {
  cap(parent, dark(c, 0.11), { front: 0.987, back: 0.406, temple: 0.084, lift: 0.1, pad: 0.033 });
  for (let i = 0; i < 21; i++) {
    const a = (TAU * (i + 0.12)) / 21,
      s = Math.sin(a),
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
    const transitions = [
      p0,
      p1,
      p2,
      [x, 0.801 + 0.17 * front, z + 0.014],
      [x + 0.028 * Math.sin(i), mix(0.768, lengthEnd, 0.51), z - 0.025 + 0.041 * Math.sin(i * 2.3)],
      [
        x + 0.041 * s + 0.061 * Math.cos(i * 2.1),
        lengthEnd + 0.07,
        z - 0.055 + 0.032 * Math.cos(i),
      ],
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
    const tone = i % 4 === 1 ? pale(c, 0.02) : c;
    lock(
      parent,
      tone,
      transitions,
      [width * 0.6, width, width * 1.1, width, width * 0.91, width * 0.83, width * 0.15],
      [width * 0.59, width * 0.95, width, width * 0.99, width * 0.9, width * 0.8, width * 0.15],
      { out: [s, 0.15, f], sides: 8, steps: 21 },
    );
    if ([2, 5, 12, 18].includes(i)) {
      const end = transitions[5];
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
function twinBraids(parent, c) {
  cap(parent, c, { front: 1.036, back: 0.428, temple: 0.124, lift: 0.057 });
  combBack(parent, c, { count: 11, top: 0.06 });
  curtainFringe(parent, c, true);
  for (const s of [-1, 1]) {
    const path = [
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
function circlet(parent, c) {
  cap(parent, c, { front: 1.02, back: 0.406, temple: 0.08, lift: 0.073 });
  combBack(parent, c, { count: 13 });
  const path = [];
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
function tailVolume(parent, c, path, width, depth, { sweep = 0, out = [0, 0, -1] } = {}) {
  const spine = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const fall = [0.28, 0.72, 1, 0.88, 0.51, 0.04],
    steps = 18,
    shape = [];
  const radii = (t) => {
    const n = t * (fall.length - 1),
      i = Math.min(fall.length - 2, Math.floor(n));
    return mix(fall[i], fall[i + 1], n - i);
  };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      axis = spine.getTangent(t).normalize();
    const right = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const front = new THREE.Vector3().crossVectors(axis, right).normalize();
    shape.push({ point: spine.getPoint(t), right, front });
  }
  const g = geometryGrid(22, steps, (u, v, j) => {
    const a = u * TAU,
      r = radii(v),
      f = shape[j],
      bend = a + sweep * v;
    const ridge = 1 + 0.068 * Math.cos(7 * bend + 0.8 * v);
    return f.point
      .clone()
      .addScaledVector(f.right, r * width * Math.cos(bend) * ridge)
      .addScaledVector(f.front, r * depth * Math.sin(bend) * ridge)
      .toArray();
  });
  mesh(parent, g, c);
  for (let i = 0; i < 7; i++) {
    const path = [];
    for (let j = 0; j <= steps; j += 3) {
      const t = j / steps,
        f = shape[j],
        a = (i * TAU) / 7 + sweep * t + 0.11 * Math.sin(t * PI),
        r = radii(t);
      path.push(
        f.point
          .clone()
          .addScaledVector(f.right, r * width * 0.99 * Math.cos(a))
          .addScaledVector(f.front, r * depth * 1.005 * Math.sin(a))
          .toArray(),
      );
    }
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.03) : c,
      path,
      [0.013, 0.048, 0.055, 0.054, 0.034, 0.003],
      [0.009, 0.028, 0.031, 0.029, 0.018, 0.002],
      { out, sides: 7, steps: 16 },
    );
  }
}
function pony(parent, c) {
  cap(parent, c, { front: 1.014, back: 0.418, temple: 0.103, lift: 0.072 });
  combBack(parent, c);
  const anchor = [0.03, 1.271, -0.389];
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
function bubble(parent, c) {
  cap(parent, c, { front: 1.01, back: 0.415, temple: 0.086, lift: 0.083 });
  combBack(parent, c);
  curtainFringe(parent, c, true);
  const spine = [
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
  const puff = [
    [0.404, 1.328, -0.338, 0.154, 0.152, 0.138, 0.41],
    [0.652, 1.32, -0.492, 0.209, 0.184, 0.165, 0.72],
    [0.822, 0.997, -0.57, 0.185, 0.219, 0.16, 0.25],
    [0.857, 0.593, -0.575, 0.141, 0.192, 0.129, -0.11],
    [0.781, 0.287, -0.607, 0.087, 0.128, 0.093, -0.23],
  ];
  for (const [x, y, z, rx, ry, rz, a] of puff) {
    oval(parent, c, [x, y, z], [rx, ry, rz], [0.04, 0, -a]);
    const pts = [
      [x - rx * 0.41, y + ry * 0.75, z + rz * 0.52],
      [x - rx * 0.5, y, z + rz * 0.79],
      [x - rx * 0.21, y - ry * 0.73, z + rz * 0.6],
    ];
    lock(parent, pale(c, 0.028), pts, [0.004, 0.024, 0.003], [0.003, 0.013, 0.002], {
      out: [0.1, 0, 1],
      steps: 9,
    });
  }
  const bands = [
    [0.495, 1.355, -0.4, 0.1, 0.035, 0.1, 0.68],
    [0.767, 1.183, -0.535, 0.105, 0.031, 0.099, 0.38],
    [0.852, 0.803, -0.572, 0.084, 0.032, 0.078, 0.02],
    [0.826, 0.422, -0.595, 0.066, 0.027, 0.061, -0.16],
  ];
  for (const [x, y, z, rx, ry, rz, a] of bands)
    ribbon(parent, [x, y, z], [rx, ry, rz], '#cdb98d', [0, 0, -a]);
}
function pigtails(parent, c) {
  cap(parent, c, { front: 1.0, back: 0.407, temple: 0.077, lift: 0.061 });
  fringe(parent, c, { count: 7, part: 0.07, depth: 0.053 });
  for (const s of [-1, 1]) {
    const base = [s * 0.514, 1.2, -0.228];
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
function puffs(parent, c) {
  cap(parent, c, { front: 1.025, back: 0.398, temple: 0.132, lift: 0.048 });
  combBack(parent, c, { count: 13, top: 0.048 });
  for (const s of [-1, 1]) {
    ribbon(parent, [s * 0.51, 1.155, -0.108], [0.134, 0.138, 0.13], '#ca977b', [0, 0, s * 0.65]);
    const p = [s * 0.662, 1.315, -0.129];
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
function knot(parent, c) {
  cap(parent, c, { front: 1.026, back: 0.424, temple: 0.13, lift: 0.056 });
  combBack(parent, c, { count: 14, top: 0.055 });
  const p = [0.024, 1.425, -0.1];
  ribbon(parent, [0.026, 1.311, -0.091], [0.196, 0.057, 0.174], '#ad8570');
  oval(parent, c, p, [0.257, 0.211, 0.218], [0.12, 0, -0.13]);
  for (let i = 0; i < 7; i++) {
    const pts = [];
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
function hawk(parent, c) {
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
  for (let j = 0; j < 8; j++) {
    const a = j / 7,
      phi = mix(1.04, -1.77, a);
    const base = rowPoint(0, phi, 0.052, 0.032);
    const h = 0.265 + 0.228 * Math.sin(PI * (a + 0.13)),
      x = 0.035 * Math.cos(j * 2.35);
    const dy = Math.cos(phi),
      dz = Math.sin(phi);
    const pts = [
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
function victory(parent, c) {
  cap(parent, c, { front: 1.078, back: 0.345, temple: 0.098, lift: 0.064, pad: 0.025 });
  for (const s of [-1, 1]) {
    const pts = [],
      center = [s * 0.327, 1.155, 0.303];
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
    const back = [s * 0.31, 0.405, -0.45];
    oval(parent, c, back, [0.223, 0.132, 0.164], [0.28, s * 0.36, s * 0.48]);
  }
}
function chignon(parent, c) {
  cap(parent, c, { front: 1.067, back: 0.402, temple: 0.088, lift: 0.042, pad: 0.021 });
  for (let i = 0; i < 16; i++) {
    const a = ((i / 15) * 2 - 1) * 2.81;
    const path = [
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
  const ctr = [0.264, 0.403, -0.558];
  oval(parent, c, ctr, [0.265, 0.18, 0.189], [0.19, 0.31, -0.21]);
  const coil = [];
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
const styles = {
  bald: () => {},
  buzz,
  crop: french,
  pixie,
  quiff,
  curtains,
  afro: cloud,
  coils: curlsRing,
  cornrows,
  locs,
  twinbraids: twinBraids,
  crown: circlet,
  ponytail: pony,
  bubble,
  pigtails,
  puffs,
  topknot: knot,
  mohawk: hawk,
  mullet,
  shag,
  longwaves: waves,
  hime,
  victory,
  chignon,
};
export function drawHairStyle(parent, id, color) {
  const draw = styles[id];
  if (!draw) return false;
  draw(parent, color);
  return true;
}

// A radial mask follows the hair around the head, including its rear surface.
// Preserve the original geometry in case a renderer reuses a wig between edits.
const originalGeometry = new WeakMap();
export function applyHairDye(hairGroup, mode, color) {
  const tinted = mode === 'tips' || mode === 'split' || mode === 'streaks';
  const pieces = [];
  hairGroup.traverse((piece) => {
    if (!piece.isMesh || piece.userData.hairTrim) return;
    const original = originalGeometry.get(piece);
    if (original) {
      if (piece.geometry !== original) piece.geometry.dispose();
      piece.geometry = original;
      originalGeometry.delete(piece);
    }
    if (tinted && piece.userData.paint) pieces.push(piece);
  });
  if (!pieces.length) return;
  hairGroup.updateWorldMatrix(true, true);
  const inverse = hairGroup.matrixWorld.clone().invert();
  const point = new THREE.Vector3(),
    matrix = new THREE.Matrix4(),
    target = new THREE.Color(color);
  const base = new THREE.Color(),
    paint = new THREE.Color();
  let minY = Infinity,
    maxY = -Infinity;
  for (const piece of pieces) {
    matrix.multiplyMatrices(inverse, piece.matrixWorld);
    const pos = piece.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = point.fromBufferAttribute(pos, i).applyMatrix4(matrix).y;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  for (const piece of pieces) {
    matrix.multiplyMatrices(inverse, piece.matrixWorld);
    const geo = piece.geometry;
    originalGeometry.set(piece, geo);
    const next = geo.clone(),
      pos = next.attributes.position,
      existing = geo.attributes.color;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      const angle = Math.atan2(point.x, point.z + 0.027),
        front = Math.max(0, Math.cos(angle));
      let t;
      if (mode === 'split') {
        t = smooth(-0.026, 0.026, point.x + 0.022 * Math.sin(3.1 * point.y));
      } else if (mode === 'tips') {
        const height = (maxY - point.y) / Math.max(0.18, maxY - minY);
        t = smooth(0.43, 0.89, height + 0.22 * front);
      } else {
        const curl = 3 * angle + 0.72 * point.y + 0.35 * Math.sin(angle * 2 + 0.35);
        t = smooth(0.48, 0.88, Math.cos(curl)) * 0.96;
      }
      if (existing) base.fromBufferAttribute(existing, i);
      else base.copy(piece.userData.paint);
      paint
        .copy(base)
        .lerp(target, t)
        .toArray(colors, i * 3);
    }
    next.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    piece.geometry = next;
  }
}
