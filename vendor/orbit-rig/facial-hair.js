import {
  THREE,
  PI,
  mesh,
  strand,
  profile,
  geometryGrid,
  signedPow,
  tint,
  pale,
  dark,
  faceSection,
  faceZ,
} from './model-kit.js';

const brown = '#483029';
const auburn = '#734832';
const black = '#39303e';
const ash = '#786865';

export const mustaches = [
  { id: 'none', name: 'Clean upper lip', color: brown },
  { id: 'chevron', name: 'Chevron', color: auburn },
  { id: 'handlebar', name: 'Handlebar', color: brown },
  { id: 'pencil', name: 'Pencil', color: black },
  { id: 'horseshoe', name: 'Horseshoe', color: brown },
  { id: 'walrus', name: 'Walrus', color: ash },
  { id: 'dali', name: 'Dalí', color: black },
  { id: 'english', name: 'English', color: brown },
  { id: 'imperial', name: 'Imperial', color: auburn },
  { id: 'lampshade', name: 'Lampshade', color: brown },
  { id: 'brush', name: 'Painter’s brush', color: auburn },
  { id: 'hungarian', name: 'Hungarian', color: brown },
  { id: 'whiskers', name: 'Long whiskers', color: black },
  { id: 'pyramid', name: 'Pyramid', color: auburn },
  { id: 'natural', name: 'Natural sweep', color: brown },
];

export const beards = [
  { id: 'none', name: 'Clean shaven', color: brown },
  { id: 'stubble', name: 'Five o’clock', color: black },
  { id: 'boxed', name: 'Short boxed', color: brown },
  { id: 'goatee', name: 'Goatee', color: auburn },
  { id: 'chinstrap', name: 'Chin strap', color: black },
  { id: 'full', name: 'Full beard', color: brown },
  { id: 'ducktail', name: 'Ducktail', color: auburn },
  { id: 'chops', name: 'Mutton chops', color: brown },
  { id: 'anchor', name: 'Anchor', color: black },
  { id: 'soulpatch', name: 'Soul patch', color: brown },
  { id: 'garibaldi', name: 'Garibaldi', color: auburn },
  { id: 'forked', name: 'Forked beard', color: brown },
  { id: 'braided', name: 'Braided beard', color: auburn },
  { id: 'balbo', name: 'Balbo', color: black },
  { id: 'sage', name: 'Sage beard', color: '#bab4b2' },
  { id: 'curly', name: 'Curly beard', color: brown },
];

const clamp = (n) => Math.min(1, Math.max(0, n));
function smooth(x) {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

// Long waxed tips leave the cheek below the jaw. Keep the free ends in
// front of the collar while the section above them follows the actual skin.
function whiskerZ(x, y) {
  if (y >= 0.135) return faceZ(x, y);
  return faceZ(x, 0.135) + 0.13 * (y - 0.135);
}

// Each control point sets x, y, cross-section width, depth and optional lift.
function whiskerPair(head, samples, color, surfaceZ = whiskerZ) {
  for (const side of [-1, 1]) {
    const points = [],
      widths = [],
      depths = [];
    for (const [x, y, width, depth, lift] of samples) {
      points.push([side * x, y, surfaceZ(x, y) + (lift ?? 0.01 + 0.47 * depth)]);
      widths.push(width);
      depths.push(depth);
    }
    strand(head, points, widths, depths, color, {
      steps: Math.max(20, samples.length * 4),
      sides: 10,
    });
  }
}

const whiskerShapes = {
  pencil: [
    [0.019, 0.348, 0.006, 0.01],
    [0.064, 0.354, 0.014, 0.015],
    [0.142, 0.346, 0.015, 0.017],
    [0.213, 0.328, 0.012, 0.015],
    [0.269, 0.321, 0.002, 0.003],
  ],
  handlebar: [
    [0.006, 0.352, 0.014, 0.015],
    [0.075, 0.35, 0.034, 0.037],
    [0.166, 0.337, 0.042, 0.048],
    [0.265, 0.333, 0.038, 0.044],
    [0.338, 0.363, 0.03, 0.036, 0.05],
    [0.377, 0.418, 0.022, 0.03, 0.065],
    [0.361, 0.454, 0.015, 0.02, 0.079],
    [0.329, 0.461, 0.008, 0.013, 0.085],
    [0.315, 0.445, 0.002, 0.003, 0.087],
  ],
  horseshoe: [
    [0.001, 0.355, 0.019, 0.021],
    [0.081, 0.353, 0.035, 0.038],
    [0.177, 0.34, 0.04, 0.043],
    [0.244, 0.304, 0.038, 0.038],
    [0.269, 0.241, 0.036, 0.035],
    [0.273, 0.163, 0.033, 0.031],
    [0.268, 0.099, 0.029, 0.027],
    [0.26, 0.079, 0.018, 0.019],
  ],
  walrus: [
    [0.002, 0.37, 0.026, 0.027],
    [0.068, 0.367, 0.05, 0.05],
    [0.151, 0.349, 0.054, 0.056],
    [0.224, 0.315, 0.054, 0.055],
    [0.269, 0.265, 0.045, 0.049],
    [0.292, 0.225, 0.034, 0.037],
    [0.308, 0.199, 0.007, 0.011],
  ],
  dali: [
    [0.01, 0.351, 0.013, 0.018],
    [0.071, 0.349, 0.02, 0.025],
    [0.159, 0.34, 0.018, 0.021],
    [0.256, 0.358, 0.013, 0.016],
    [0.343, 0.415, 0.011, 0.014, 0.061],
    [0.412, 0.504, 0.01, 0.012, 0.101],
    [0.458, 0.597, 0.007, 0.009, 0.124],
    [0.474, 0.655, 0.0015, 0.003, 0.131],
  ],
  english: [
    [0.025, 0.355, 0.009, 0.012],
    [0.076, 0.353, 0.026, 0.032],
    [0.159, 0.35, 0.028, 0.034],
    [0.257, 0.357, 0.018, 0.022],
    [0.363, 0.377, 0.011, 0.015, 0.049],
    [0.5, 0.411, 0.0015, 0.003, 0.096],
  ],
  imperial: [
    [0.009, 0.359, 0.022, 0.024],
    [0.078, 0.354, 0.041, 0.044],
    [0.162, 0.344, 0.044, 0.048],
    [0.239, 0.35, 0.04, 0.045],
    [0.304, 0.396, 0.04, 0.045, 0.051],
    [0.318, 0.451, 0.026, 0.035, 0.073],
    [0.299, 0.48, 0.018, 0.025, 0.084],
    [0.272, 0.469, 0.012, 0.016, 0.092],
    [0.278, 0.448, 0.002, 0.004, 0.096],
  ],
  hungarian: [
    [0.002, 0.363, 0.025, 0.035],
    [0.089, 0.354, 0.047, 0.057],
    [0.2, 0.341, 0.05, 0.068],
    [0.293, 0.355, 0.042, 0.053, 0.053],
    [0.382, 0.4, 0.033, 0.043, 0.078],
    [0.457, 0.448, 0.019, 0.029, 0.098],
    [0.508, 0.465, 0.002, 0.005, 0.108],
  ],
  whiskers: [
    [0.013, 0.355, 0.013, 0.018],
    [0.095, 0.347, 0.025, 0.03],
    [0.186, 0.328, 0.026, 0.032],
    [0.243, 0.294, 0.025, 0.028],
    [0.268, 0.217, 0.024, 0.028],
    [0.275, 0.125, 0.022, 0.025],
    [0.282, 0.037, 0.02, 0.023],
    [0.302, -0.035, 0.015, 0.019],
    [0.327, -0.073, 0.003, 0.006],
  ],
  natural: [
    [0.01, 0.36, 0.009, 0.016],
    [0.061, 0.355, 0.03, 0.032],
    [0.124, 0.345, 0.034, 0.04],
    [0.188, 0.335, 0.028, 0.032],
    [0.235, 0.318, 0.016, 0.019],
    [0.254, 0.299, 0.002, 0.004],
  ],
};

// These three close-trimmed styles have a cut lower edge. A beveled
// outline follows the changing depth of the muzzle along its entire width.
const clipperShapes = {
  chevron: [
    [0, 0.348],
    [0.047, 0.378],
    [0.119, 0.373],
    [0.201, 0.348],
    [0.273, 0.299],
    [0.283, 0.28],
    [0.231, 0.295],
    [0.156, 0.323],
    [0.081, 0.326],
    [0.028, 0.32],
    [0, 0.327],
  ],
  lampshade: [
    [0, 0.369],
    [0.116, 0.373],
    [0.182, 0.352],
    [0.238, 0.312],
    [0.242, 0.293],
    [0.174, 0.299],
    [0.098, 0.313],
    [0.04, 0.315],
    [0, 0.312],
  ],
  brush: [
    [0, 0.367],
    [0.052, 0.38],
    [0.123, 0.375],
    [0.169, 0.362],
    [0.174, 0.306],
    [0.154, 0.309],
    [0.139, 0.304],
    [0.124, 0.31],
    [0.109, 0.306],
    [0.091, 0.312],
    [0.067, 0.308],
    [0.044, 0.313],
    [0, 0.316],
  ],
  pyramid: [
    [0, 0.392],
    [0.036, 0.382],
    [0.115, 0.359],
    [0.196, 0.332],
    [0.231, 0.309],
    [0.165, 0.308],
    [0.087, 0.322],
    [0.023, 0.331],
    [0, 0.332],
  ],
};

function relief(
  head,
  outline,
  color,
  { lift = 0.012, thickness = 0.025, bevel = 0.006, surfaceZ = whiskerZ } = {},
) {
  const shape = new THREE.Shape();
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const prev = outline[(i + n - 1) % n],
      current = outline[i],
      next = outline[(i + 1) % n];
    const before = [
      current[0] + 0.17 * (prev[0] - current[0]),
      current[1] + 0.17 * (prev[1] - current[1]),
    ];
    const after = [
      current[0] + 0.17 * (next[0] - current[0]),
      current[1] + 0.17 * (next[1] - current[1]),
    ];
    if (i === 0) shape.moveTo(...before);
    else shape.lineTo(...before);
    shape.quadraticCurveTo(...current, ...after);
  }
  shape.closePath();
  const surface = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 3,
  });
  const p = surface.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + surfaceZ(p.getX(i), p.getY(i)) + lift);
  surface.computeVertexNormals();
  mesh(head, surface, color);
}

function foldedTrim(head, outline, color) {
  const right = outline.slice(1, -1);
  const full = [
    ...outline,
    ...right
      .slice()
      .reverse()
      .map(([x, y]) => [-x, y]),
  ];
  relief(head, full, color);
}

export function drawMustache(head, id, color = brown) {
  const shape = clipperShapes[id];
  if (shape) {
    foldedTrim(head, shape, color);
    return;
  }
  const samples = whiskerShapes[id];
  if (!samples) return;
  whiskerPair(head, samples, color);
  if (id === 'imperial') {
    whiskerPair(
      head,
      [
        [0.16, 0.344, 0.013, 0.015, 0.035],
        [0.245, 0.351, 0.028, 0.031, 0.048],
        [0.324, 0.386, 0.033, 0.034, 0.057],
        [0.372, 0.438, 0.016, 0.021, 0.078],
        [0.368, 0.475, 0.002, 0.004, 0.097],
      ],
      pale(color, 0.025),
    );
  } else if (id === 'walrus') {
    whiskerPair(
      head,
      [
        [0.12, 0.365, 0.008, 0.014, 0.049],
        [0.177, 0.34, 0.012, 0.016, 0.057],
        [0.219, 0.299, 0.012, 0.016, 0.057],
        [0.253, 0.247, 0.004, 0.007, 0.049],
      ],
      pale(color, 0.035),
    );
  }
}

// One continuous cheek-to-chin shell keeps the hair flush with the face
// as it turns. Different cuts each control the upper line, lower contour,
// projection and growth direction. The underside returns to the neck.
const cuts = {
  stubble: { span: 1.9, top: 'high', drop: 0.033, bulk: 0.005, bottom: 0.026, ribs: 0 },
  boxed: { span: 1.93, top: 'boxed', drop: 0.076, bulk: 0.044, bottom: 0.044, ribs: 11 },
  goatee: {
    span: 0.71,
    top: 'goatee',
    drop: 0.178,
    bulk: 0.063,
    bottom: 0.045,
    ribs: 6,
    taper: 0.3,
  },
  chinstrap: { span: 1.88, top: 'strap', drop: 0.059, bulk: 0.026, bottom: 0.033, ribs: 0 },
  full: { span: 1.92, top: 'high', drop: 0.195, bulk: 0.078, bottom: 0.064, ribs: 12, taper: 0.09 },
  ducktail: {
    span: 1.86,
    top: 'high',
    drop: 0.336,
    bulk: 0.092,
    bottom: 0.057,
    ribs: 11,
    taper: 0.34,
    tip: 'point',
  },
  chops: { span: 1.91, top: 'chops', drop: 0.069, bulk: 0.085, bottom: 0.079, ribs: 7, gap: 0.47 },
  garibaldi: {
    span: 1.97,
    top: 'high',
    drop: 0.256,
    bulk: 0.111,
    bottom: 0.083,
    ribs: 13,
    tip: 'round',
  },
  forked: {
    span: 1.9,
    top: 'boxed',
    drop: 0.287,
    bulk: 0.087,
    bottom: 0.055,
    ribs: 10,
    tip: 'fork',
    taper: 0.16,
  },
  braided: {
    span: 1.83,
    top: 'high',
    drop: 0.174,
    bulk: 0.086,
    bottom: 0.058,
    ribs: 10,
    taper: 0.23,
    tip: 'point',
  },
  balbo: {
    span: 1.19,
    top: 'balbo',
    drop: 0.115,
    bulk: 0.054,
    bottom: 0.041,
    ribs: 8,
    taper: 0.17,
  },
  sage: {
    span: 1.88,
    top: 'high',
    drop: 0.445,
    bulk: 0.114,
    bottom: 0.064,
    ribs: 12,
    tip: 'swept',
    taper: 0.48,
  },
  curly: {
    span: 1.94,
    top: 'high',
    drop: 0.178,
    bulk: 0.097,
    bottom: 0.061,
    ribs: 13,
    tip: 'round',
  },
};

function topLine(type, a) {
  const side = smooth((a - 0.25) / 1.2);
  const ear = smooth((a - 1.53) / 0.47);
  switch (type) {
    case 'strap':
      return 0.084 + 0.081 * side + 0.305 * smooth((a - 0.98) / 0.54) - 0.225 * ear;
    case 'goatee':
      return 0.166 - 0.038 * smooth(a / 0.62);
    case 'balbo':
      return 0.133 + 0.048 * smooth((a - 0.23) / 0.79);
    case 'boxed':
      return (
        0.157 + 0.05 * smooth((a - 0.2) / 0.34) + 0.245 * smooth((a - 0.62) / 0.88) - 0.235 * ear
      );
    case 'chops':
      return (
        0.17 + 0.095 * smooth((a - 0.48) / 0.42) + 0.264 * smooth((a - 0.87) / 0.65) - 0.231 * ear
      );
    default:
      return 0.167 + 0.3 * side + 0.034 * smooth((a - 1.1) / 0.36) - 0.238 * ear;
  }
}

function jawPoint(theta, y) {
  const [, rx, rz, cz] = faceSection(y);
  return [rx * signedPow(Math.sin(theta), 0.88), y, cz + rz * signedPow(Math.cos(theta), 0.88)];
}

function edgeWeight(cut, a) {
  const side = smooth((cut.span - a) / 0.145);
  return cut.gap ? side * smooth((a - cut.gap) / 0.13) : side;
}

function outer(cut, theta, v) {
  const a = Math.abs(theta),
    across = a / cut.span,
    edge = edgeWeight(cut, a);
  const top = topLine(cut.top, a);
  const jaw = Math.min(top - 0.027, cut.bottom + 0.121 * Math.pow(across, 1.8));
  const base = top - (top - jaw) * edge * (1 - v);
  const p = jawPoint(theta, base);
  const front = Math.max(0, Math.cos((across * PI) / 2));
  let length = 0.28 + 0.72 * front;
  if (cut.tip === 'point') length = 0.17 + 0.83 * Math.exp(-2.6 * across);
  if (cut.tip === 'swept')
    length = 0.17 + 0.83 * Math.exp((-3.05 * Math.abs(theta - 0.12)) / cut.span);
  if (cut.tip === 'round') length = 0.43 + 0.57 * Math.pow(front, 0.7);
  if (cut.tip === 'fork') length = 0.33 + front * 0.65 - 0.62 * Math.exp((-theta * theta) / 0.043);
  const lower = Math.pow(1 - v, 1.55) * edge;
  const body = Math.sin(PI * (0.22 + 0.78 * v)) ** 0.64;
  const grain = cut.ribs ? Math.cos(theta * cut.ribs + Math.sin(theta * 2.6) * (1 - v) * 1.35) : 0;
  const puff = 0.006 + cut.bulk * edge * (body + 0.6 * lower) * (0.94 + 0.15 * grain);
  p[0] = p[0] * (1 - (cut.taper || 0) * lower * front) + Math.sin(theta) * puff;
  if (cut.tip === 'swept') p[0] += 0.055 * lower * front;
  p[1] -= cut.drop * length * lower;
  p[2] += Math.cos(theta) * puff + cut.drop * 0.17 * lower * front;
  return p;
}
function shellPoint(cut, theta, v) {
  const underside = 0.19;
  if (v >= underside) return outer(cut, theta, (v - underside) / (1 - underside));
  const f = v / underside,
    a = Math.abs(theta),
    apron = edgeWeight(cut, a);
  const lip = outer(cut, theta, 0);
  const neck = [
    lip[0] * (1 - 0.67 * apron),
    lip[1] + (cut.drop * 0.73 + 0.07) * apron,
    lip[2] * (1 - 0.84 * apron) + 0.048 * apron,
  ];
  const bend = Math.sin(PI * f) * 0.016 * apron;
  return [
    neck[0] * (1 - f) + lip[0] * f,
    neck[1] * (1 - f) + lip[1] * f - bend,
    neck[2] * (1 - f) + lip[2] * f,
  ];
}
function beardShell(head, cut, from, to, color, skin, stubble) {
  const columns = Math.ceil((to - from) * 18),
    rows = 20;
  const geo = geometryGrid(
    columns,
    rows,
    (u, v) => shellPoint(cut, from + (to - from) * u, v),
    false,
  );
  const colors = new Float32Array(geo.attributes.position.count * 3);
  const base = new THREE.Color(color),
    face = new THREE.Color(skin),
    paint = new THREE.Color();
  let index = 0;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= columns; i++) {
      const theta = from + ((to - from) * i) / columns;
      const grain = cut.ribs
        ? Math.cos(cut.ribs * theta + Math.sin(theta * 2.6) * (1 - v) * 1.35)
        : 0;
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
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  mesh(head, geo, color);
}

// Fine stubble is one small mesh. A fixed integer sequence keeps skin detail
// stable when an avatar is recolored, reloaded or rotated.
function stipple(head, cut, color, skin) {
  const coords = [],
    indices = [];
  let seed = 0x12bc71;
  const random = () => {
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  mesh(head, geo, tint(skin, color, 0.7));
}

function strandsOfGrowth(head, cut, color, count) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const theta = (0.22 + (i * (cut.span - 0.52)) / Math.max(1, count - 1)) * side;
      const pts = [];
      for (let j = 0; j < 6; j++) {
        const v = 0.06 + (0.74 * j) / 5;
        const angle = theta * (0.88 + 0.12 * v) + 0.04 * side * Math.sin(v * PI);
        const p = outer(cut, angle, v);
        const lift = 0.006;
        p[0] += Math.sin(angle) * lift;
        p[2] += Math.cos(angle) * lift;
        pts.push(p);
      }
      strand(
        head,
        pts,
        [0.002, 0.012, 0.018, 0.014, 0.006, 0.001],
        [0.001, 0.007, 0.008, 0.007, 0.003, 0.001],
        i % 2 ? pale(color, 0.02) : dark(color, 0.05),
        { steps: 12, sides: 6, out: [Math.sin(theta), 0, Math.cos(theta)] },
      );
    }
  }
}
function soulPatch(head, color) {
  const outline = [
    [0, 0.174],
    [0.039, 0.165],
    [0.044, 0.154],
    [0.028, 0.133],
    [0.007, 0.111],
    [0, 0.106],
    [-0.009, 0.116],
    [-0.026, 0.137],
    [-0.043, 0.154],
    [-0.037, 0.167],
  ];
  relief(head, outline, color, { lift: 0.011, thickness: 0.015, bevel: 0.004, surfaceZ: faceZ });
}
function anchor(head, color) {
  whiskerPair(
    head,
    [
      [0.0, 0.086, 0.029, 0.033],
      [0.074, 0.084, 0.028, 0.033],
      [0.162, 0.103, 0.027, 0.029],
      [0.244, 0.14, 0.023, 0.025],
      [0.301, 0.177, 0.019, 0.02],
      [0.331, 0.2, 0.002, 0.004],
    ],
    color,
    faceZ,
  );
  relief(
    head,
    [
      [0, 0.179],
      [0.035, 0.172],
      [0.025, 0.149],
      [0.025, 0.111],
      [0.054, 0.084],
      [0, 0.067],
      [-0.054, 0.084],
      [-0.025, 0.111],
      [-0.025, 0.149],
      [-0.035, 0.172],
    ],
    color,
    { lift: 0.014, thickness: 0.019, bevel: 0.005, surfaceZ: faceZ },
  );
}
function braid(head, color) {
  const copies = 3;
  for (let k = 0; k < copies; k++) {
    const phase = (k * 2 * PI) / copies,
      points = [],
      width = [],
      depth = [];
    for (let j = 0; j <= 13; j++) {
      const t = j / 13,
        turn = phase + t * PI * 3.2;
      const r = 0.062 * (1 - 0.5 * t);
      points.push([
        r * Math.cos(turn),
        -0.057 - 0.267 * t,
        0.405 + 0.044 * Math.sin(turn) - 0.018 * t,
      ]);
      width.push(0.038 - 0.018 * t);
      depth.push(0.031 - 0.013 * t);
    }
    strand(head, points, width, depth, k === 1 ? pale(color, 0.032) : color, {
      steps: 24,
      sides: 8,
    });
  }
  const band = profile(
    head,
    [
      [-0.332, 0.043, 0.048, 0.386],
      [-0.329, 0.052, 0.048, 0.386],
      [-0.297, 0.053, 0.05, 0.386],
      [-0.292, 0.043, 0.045, 0.386],
    ],
    '#cab077',
    { segments: 16, surface: 'metal' },
  );
  band.rotation.z = 0.045;
  strand(
    head,
    [
      [0, -0.318, 0.383],
      [-0.001, -0.349, 0.383],
      [0.008, -0.377, 0.376],
      [0.019, -0.391, 0.369],
    ],
    [0.031, 0.036, 0.02, 0.002],
    [0.029, 0.032, 0.019, 0.002],
    color,
    { steps: 12, sides: 8 },
  );
}
function curlTexture(head, cut, color) {
  for (let row = 0; row < 3; row++) {
    const places = 8 + row * 2;
    for (let i = 0; i < places; i++) {
      const center = -1.57 + (3.14 * (i + (row % 2 ? 0.72 : 0.5))) / places;
      const centerV = 0.17 + row * 0.25;
      const pts = [];
      for (let j = 0; j < 9; j++) {
        const t = j / 8,
          phase = (-0.6 + 1.63 * t) * PI;
        const theta = center + Math.cos(phase) * 0.1,
          v = centerV + Math.sin(phase) * 0.11;
        const p = outer(cut, theta, v);
        const relief = Math.sin(PI * t) * 0.013;
        p[0] += Math.sin(theta) * relief;
        p[2] += Math.cos(theta) * relief;
        pts.push(p);
      }
      strand(
        head,
        pts,
        [0.003, 0.014, 0.019, 0.017, 0.005],
        [0.002, 0.011, 0.016, 0.014, 0.003],
        (i + row) % 3 ? color : pale(color, 0.032),
        { steps: 11, sides: 6, out: [Math.sin(center), 0, Math.cos(center)] },
      );
    }
  }
}

export function drawBeard(head, id, color = brown, skin = '#e5ac80') {
  if (id === 'soulpatch') {
    soulPatch(head, color);
    return;
  }
  if (id === 'anchor') {
    anchor(head, color);
    return;
  }
  const cut = cuts[id];
  if (!cut) return;
  if (cut.gap) {
    beardShell(head, cut, -cut.span, -cut.gap, color, skin, false);
    beardShell(head, cut, cut.gap, cut.span, color, skin, false);
  } else beardShell(head, cut, -cut.span, cut.span, color, skin, id === 'stubble');
  if (id === 'stubble') stipple(head, cut, color, skin);
  if (['full', 'ducktail', 'garibaldi', 'forked', 'sage', 'braided'].includes(id))
    strandsOfGrowth(head, cut, color, id === 'sage' ? 7 : 4);
  if (id === 'braided') braid(head, color);
  if (id === 'curly') curlTexture(head, cut, color);
  if (id === 'goatee' || id === 'balbo') soulPatch(head, color);
}
