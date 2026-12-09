// Accessories are built in head or chest space and are batched into the existing rig.
import {
  THREE,
  PI,
  TAU,
  INK,
  CREAM,
  group,
  mesh,
  oval,
  profile,
  patch,
  cord,
  geometryGrid,
  signedPow,
  tint,
  dark,
  pale,
  faceZ,
} from './model-kit.js';

export const extraHeadwear = [
  { id: 'club-cap', name: 'Club cap', color: '#526fa0', brim: 0.85 },
  { id: 'bucket', name: 'Bucket hat', color: '#86ab98', brim: 0.84 },
  { id: 'trail-hat', name: 'Trail hat', color: '#ad7750', brim: 0.86 },
  { id: 'beret', name: 'Artist beret', color: '#af577e', brim: 0.85 },
  { id: 'spellhat', name: 'Stargazer hat', color: '#765898', brim: 0.86 },
  { id: 'toadstool', name: 'Mushroom cap', color: '#cf6854', brim: 0.85 },
  { id: 'crown', name: 'Prism crown', color: '#d9ad5f' },
  { id: 'cat-ears', name: 'Cat ears', color: '#7e6792' },
  { id: 'sun-visor', name: 'Sun visor', color: '#dd8871' },
  { id: 'flowers', name: 'Daisy wreath', color: '#cda0d0' },
  { id: 'halo', name: 'Nimbus halo', color: '#f1cd76' },
  { id: 'aviator-cap', name: 'Flight cap', color: '#976851', brim: 0.83 },
  { id: 'silk-bow', name: 'Ribbon bow', color: '#c86e85' },
  { id: 'horns', name: 'Little horns', color: '#a06d9b' },
];
export const extraEyewear = [
  { id: 'round', name: 'Round readers', color: '#bb9969' },
  { id: 'square', name: 'Square frames', color: '#655166' },
  { id: 'cat-eye', name: 'Cat-eye frames', color: '#aa647d' },
  { id: 'aviators', name: 'Aviators', color: '#c5a671' },
  { id: 'star-glasses', name: 'Star shades', color: '#d5ae64' },
  { id: 'heart-glasses', name: 'Heart shades', color: '#cd758e' },
  { id: 'wrap-visor', name: 'Laser visor', color: '#83bcca' },
  { id: 'eye-patch', name: 'Eye patch', color: '#544453' },
  { id: 'monocle', name: 'Monocle', color: '#c8a76e' },
  { id: 'goggles', name: 'Workshop goggles', color: '#9d7258' },
  { id: 'cinema', name: 'Cinema specs', color: '#ede4d6' },
];
export const earrings = [
  { id: 'none', name: 'Bare ears', color: '#ada6b1' },
  { id: 'studs', name: 'Gem studs', color: '#64bcb6' },
  { id: 'hoops', name: 'Classic hoops', color: '#dcb96d' },
  { id: 'star-drops', name: 'Star drops', color: '#eaaa5b' },
  { id: 'pearl-drops', name: 'Pearl drops', color: '#e1c9dc' },
  { id: 'bolts', name: 'Lightning drops', color: '#dba64c' },
  { id: 'tassels', name: 'Silk tassels', color: '#a878ba' },
  { id: 'cuffs', name: 'Ear cuffs', color: '#bac6d1' },
  { id: 'crescents', name: 'Crescent drops', color: '#bc9fd9' },
];
export const neckwear = [
  { id: 'none', name: 'Bare neck', color: '#ada6b1' },
  { id: 'bandana', name: 'Trail bandana', color: '#c77768' },
  { id: 'scarf', name: 'Wrapped scarf', color: '#839bcb' },
  { id: 'bow-tie', name: 'Bow tie', color: '#aa6f9a' },
  { id: 'tie', name: 'Silk tie', color: '#688eb0' },
  { id: 'tags', name: 'Dog tags', color: '#a2b3bf' },
  { id: 'crystal', name: 'Crystal pendant', color: '#88b5c4' },
  { id: 'beads', name: 'Bead collar', color: '#c9919e' },
  { id: 'compass', name: 'Compass locket', color: '#c4a26b' },
];

const GOLD = '#c8a568';
const SILVER = '#b9c2cd';
const at = (parent, x, y, z, rx = 0, ry = 0, rz = 0) => {
  const node = group(parent, x, y, z);
  node.rotation.set(rx, ry, rz);
  return node;
};

function loop(parent, points, radius, color, surface = 'soft', segments = 40) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    true,
    'catmullrom',
    0.42,
  );
  return mesh(parent, new THREE.TubeGeometry(curve, segments, radius, 6, true), color, surface);
}
function ringXY(parent, rx, ry, radius, color, surface = 'metal') {
  const p = [];
  for (let i = 0; i < 24; i++) {
    const a = (TAU * i) / 24;
    p.push([rx * Math.cos(a), ry * Math.sin(a), 0]);
  }
  return loop(parent, p, radius, color, surface, 36);
}
function ringAround(parent, rx, rz, y, width, color, z = -0.025, surface = 'soft', rise = () => 0) {
  const p = [];
  for (let i = 0; i < 40; i++) {
    const a = (TAU * i) / 40;
    p.push([rx * Math.sin(a), y + rise(a), z + rz * Math.cos(a)]);
  }
  return loop(parent, p, width, color, surface, 64);
}
function path2D(points) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}
function plate(
  parent,
  points,
  depth,
  color,
  { bevel = 0.005, surface = 'soft', hole = null } = {},
) {
  const shape = path2D(points);
  if (hole) shape.holes.push(path2D(hole.slice().reverse()));
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geom.translate(0, 0, -depth * 0.5);
  return mesh(parent, geom, color, surface);
}
function starPoints(r, inner = 0.46, n = 5) {
  return Array.from({ length: n * 2 }, (_, i) => {
    const a = PI / 2 + (i * PI) / n,
      t = r * (i % 2 ? inner : 1);
    return [t * Math.cos(a), t * Math.sin(a)];
  });
}
function ellipsePoints(rx, ry, power = 1, count = 40) {
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * TAU;
    return [rx * signedPow(Math.cos(a), power), ry * signedPow(Math.sin(a), power)];
  });
}

// A closed rolled cloth brim has a separately lit underside when seen from below.
function brim(parent, inside, outside, y, color, lift = () => 0, thin = 0.038) {
  const sections = [
    [0, -0.46],
    [0.91, -0.46],
    [0.985, -0.29],
    [1, 0],
    [0.979, 0.34],
    [0.92, 0.5],
    [0, 0.5],
  ];
  return mesh(
    parent,
    geometryGrid(56, sections.length - 1, (u, v, j) => {
      const [t, edge] = sections[j],
        a = u * TAU;
      const rx = inside[0] + (outside[0] - inside[0]) * t,
        rz = inside[1] + (outside[1] - inside[1]) * t;
      return [rx * Math.sin(a), y + lift(a, t) + edge * thin, -0.026 + rz * Math.cos(a)];
    }),
    color,
  );
}
function hatband(parent, y, rx, rz, height, color) {
  profile(
    parent,
    [
      [y, rx * 0.989, rz * 0.988, -0.025],
      [y + 0.008, rx, rz, -0.025],
      [y + height - 0.008, rx * 0.99, rz * 0.992, -0.025],
      [y + height, rx * 0.978, rz * 0.983, -0.025],
    ],
    color,
    { segments: 44 },
  );
}
function capBill(parent, color, y = 0.866) {
  // A curved, forward-projecting brim: the back edge is buried in the band's front.
  const W = 0.603,
    nx = 30,
    ny = 6;
  function position(t, s, off) {
    const x = (t * 2 - 1) * W,
      u = x / W;
    const z = 0.24 + 0.16 * (1 - u * u) + s * (0.046 + 0.425 * (1 - u * u));
    return [x, y - 0.032 * u * u - 0.073 * s + 0.021 * Math.cos(PI * u) * s + off, z];
  }
  for (const [off, bottom] of [
    [0.012, false],
    [-0.012, true],
  ]) {
    const g = geometryGrid(nx, ny, (u, v) => position(u, bottom ? v : 1 - v, off), false);
    mesh(parent, g, bottom ? dark(color, 0.32) : color);
  }
  const stitches = [];
  for (let i = 0; i <= 26; i++) stitches.push(position(i / 26, 1, 0));
  cord(parent, stitches, 0.013, pale(color, 0.16), { steps: 40, sides: 6 });
  for (const s of [0, 1]) {
    const edge = [position(s, 0, 0), position(s, 0.5, 0), position(s, 1, 0)];
    cord(parent, edge, 0.012, color, { steps: 5, sides: 6 });
  }
}
function capShell(parent, color, base = 0.83) {
  profile(
    parent,
    [
      [base - 0.015, 0.678, 0.562, -0.025],
      [base + 0.02, 0.713, 0.595, -0.025],
      [0.985, 0.689, 0.577, -0.024],
      [1.125, 0.62, 0.531, -0.02],
      [1.235, 0.507, 0.448, -0.023],
      [1.334, 0.349, 0.319, -0.024],
      [1.397, 0.158, 0.157, -0.024],
      [1.409, 0.007, 0.007, -0.024],
    ],
    color,
    { segments: 46 },
  );
}
function capSeams(parent, color) {
  for (const a of [-2.73, -1.57, -0.48, 0.48, 1.57, 2.73]) {
    const rows = [
      [0.702, 0.588, 0.889],
      [0.667, 0.566, 1.026],
      [0.585, 0.513, 1.16],
      [0.464, 0.418, 1.266],
      [0.3, 0.275, 1.361],
      [0.08, 0.08, 1.41],
    ];
    const pts = rows.map(([rx, rz, y]) => [rx * Math.sin(a), y, rz * Math.cos(a) - 0.023]);
    cord(parent, pts, 0.007, color, { steps: 14, sides: 5 });
  }
}
function baseball(parent, c) {
  capShell(parent, c);
  hatband(parent, 0.824, 0.718, 0.598, 0.076, dark(c, 0.16));
  capBill(parent, c, 0.88);
  capSeams(parent, dark(c, 0.27));
  oval(parent, pale(c, 0.25), [0, 1.417, -0.024], [0.05, 0.024, 0.05], null, 'soft', true);
  const badge = at(parent, 0, 1.069, 0.534, -0.27);
  patch(badge, pale(c, 0.54), [0, 0, 0], [0.155, 0.105, 0.016], 0.033);
  const star = plate(badge, starPoints(0.041), 0.007, c, { bevel: 0.0015 });
  star.position.z = 0.014;
}
function bucket(parent, c) {
  profile(
    parent,
    [
      [0.854, 0.699, 0.594, -0.025],
      [0.921, 0.709, 0.602, -0.025],
      [1.073, 0.687, 0.571, -0.024],
      [1.225, 0.602, 0.508, -0.017],
      [1.308, 0.529, 0.454, -0.022],
      [1.322, 0.385, 0.338, -0.023],
      [1.32, 0.004, 0.003, -0.023],
    ],
    c,
    { segments: 42 },
  );
  brim(
    parent,
    [0.696, 0.585],
    [0.878, 0.743],
    0.914,
    c,
    (a, t) => -0.169 * t + 0.015 * Math.cos(2 * a + 0.3) * t,
  );
  hatband(parent, 0.908, 0.718, 0.606, 0.083, dark(c, 0.31));
  for (const t of [0.46, 0.76])
    ringAround(
      parent,
      0.696 + 0.182 * t,
      0.585 + 0.158 * t,
      0.934 - 0.169 * t,
      0.006,
      pale(c, 0.21),
      -0.026,
      'soft',
      (a) => 0.015 * Math.cos(2 * a + 0.3) * t,
    );
  const label = at(parent, -0.34, 0.952, 0.503, 0, -0.47);
  patch(label, CREAM, [0, 0, 0], [0.123, 0.059, 0.011], 0.011);
  patch(label, c, [0, 0, 0.008], [0.065, 0.013, 0.004], 0.002);
}
function trail(parent, c) {
  const tilt = (a, t) =>
    (0.135 * Math.pow(Math.abs(Math.sin(a)), 3) - 0.039 * Math.cos(a)) * (t * t);
  brim(parent, [0.67, 0.549], [0.99, 0.765], 0.902, c, tilt, 0.05);
  const rows = [
    [0.875, 0.691, 0.58],
    [0.911, 0.704, 0.589],
    [1.019, 0.686, 0.563],
    [1.205, 0.608, 0.507],
    [1.354, 0.494, 0.421],
    [1.403, 0.351, 0.315],
    [1.376, 0.221, 0.177],
    [1.342, 0.065, 0.056],
    [1.34, 0.004, 0.004],
  ];
  mesh(
    parent,
    geometryGrid(48, rows.length - 1, (u, v, j) => {
      const a = u * TAU,
        [y, rx, rz] = rows[j],
        pinch = j >= 4 ? 0.057 * Math.cos(a) ** 2 : 0;
      return [
        (rx - pinch) * Math.sin(a),
        y + 0.031 * Math.sin(a) ** 2 * (j >= 4 ? 1 : 0),
        -0.032 + rz * Math.cos(a),
      ];
    }),
    c,
  );
  hatband(parent, 0.912, 0.706, 0.595, 0.087, dark(c, 0.66));
  ringAround(parent, 0.704, 0.59, 1.002, 0.01, pale(c, 0.26));
  const buckle = at(parent, -0.297, 0.959, 0.514, 0, -0.42);
  patch(buckle, GOLD, [0, 0, 0], [0.101, 0.066, 0.012], 0.014, null, 'metal');
  patch(buckle, dark(c, 0.56), [0, 0, 0.009], [0.065, 0.034, 0.005], 0.006);
}
function beret(parent, c) {
  hatband(parent, 0.82, 0.712, 0.59, 0.113, dark(c, 0.44));
  profile(
    parent,
    [
      [0.878, 0.681, 0.555, -0.016],
      [0.921, 0.728, 0.603, -0.023, -0.007],
      [1.04, 0.78, 0.649, -0.026, -0.049],
      [1.175, 0.764, 0.653, -0.047, -0.106],
      [1.252, 0.664, 0.59, -0.07, -0.144],
      [1.315, 0.458, 0.429, -0.058, -0.143],
      [1.35, 0.236, 0.221, -0.038, -0.139],
      [1.362, 0.01, 0.008, -0.024, -0.139],
    ],
    c,
    { segments: 52 },
  );
  cord(
    parent,
    [
      [-0.14, 1.345, -0.028],
      [-0.136, 1.403, -0.03],
      [-0.174, 1.422, -0.044],
    ],
    [0.026, 0.026, 0.017],
    dark(c, 0.24),
    { sides: 8, steps: 7 },
  );
  const pin = at(parent, 0.467, 1.105, 0.491, 0, 0.67, -0.1);
  plate(pin, starPoints(0.063, 0.45, 4), 0.01, '#e4ca91', { bevel: 0.002, surface: 'metal' });
}
function sorcerer(parent, c) {
  brim(
    parent,
    [0.66, 0.556],
    [0.962, 0.772],
    0.897,
    c,
    (a, t) => (0.055 * Math.sin(2 * a + 0.7) - 0.029 * Math.cos(a)) * t * t,
    0.047,
  );
  profile(
    parent,
    [
      [0.865, 0.686, 0.572, -0.024],
      [0.932, 0.702, 0.593, -0.024],
      [1.1, 0.607, 0.525, -0.025],
      [1.288, 0.493, 0.448, -0.027, 0.037],
      [1.461, 0.377, 0.34, -0.035, 0.081],
      [1.634, 0.243, 0.235, -0.044, 0.121],
      [1.787, 0.142, 0.14, -0.041, 0.061],
      [1.879, 0.078, 0.078, -0.04, -0.067],
      [1.884, 0.045, 0.047, -0.032, -0.195],
      [1.844, 0.005, 0.005, -0.026, -0.319],
    ],
    c,
    { segments: 42 },
  );
  hatband(parent, 0.914, 0.711, 0.598, 0.09, dark(c, 0.58));
  const buckle = at(parent, 0, 0.963, 0.576);
  patch(buckle, GOLD, [0, 0, 0], [0.158, 0.094, 0.024], 0.016, null, 'metal');
  patch(buckle, dark(c, 0.58), [0, 0, 0.017], [0.105, 0.05, 0.008], 0.008);
  for (const [x, y, z, s, ry] of [
    [-0.34, 1.085, 0.421, 0.048, -0.54],
    [0.254, 1.295, 0.369, 0.062, 0.41],
    [0.099, 1.516, 0.252, 0.039, 0.16],
    [-0.105, 1.368, 0.344, 0.027, -0.25],
    [0.48, 1.155, -0.21, 0.048, 1.96],
  ]) {
    const token = at(parent, x, y, z, -0.31, ry, 0.16);
    plate(token, starPoints(s, 0.34, 4), 0.008, '#e6cabb', { bevel: 0.0015 });
  }
}
function mushroom(parent, c) {
  // The lower lip sweeps upward from the forehead, keeping the eyes clear.
  const rows = [
    [0.855, 0.659, 0.547],
    [0.842, 0.71, 0.588],
    [0.818, 0.801, 0.661],
    [0.824, 0.882, 0.736],
    [0.852, 0.928, 0.786],
    [0.879, 0.938, 0.799],
  ];
  profile(
    parent,
    rows.map(([y, x, z]) => [y, x, z, -0.034]),
    '#efdec0',
    { segments: 64 },
  );
  profile(
    parent,
    [
      [0.86, 0.924, 0.782, -0.034],
      [0.882, 0.95, 0.809, -0.034],
      [0.946, 0.931, 0.795, -0.034],
      [1.051, 0.884, 0.755, -0.036],
      [1.218, 0.767, 0.675, -0.044],
      [1.376, 0.59, 0.549, -0.051],
      [1.501, 0.382, 0.366, -0.066],
      [1.552, 0.185, 0.185, -0.071],
      [1.559, 0.007, 0.006, -0.071],
    ],
    c,
    { segments: 58 },
  );
  for (let k = 0; k < 24; k++) {
    const a = (TAU * k) / 24,
      q = a + 0.03 * (k % 2 ? 1 : -1),
      s = Math.sin(a),
      z = Math.cos(a);
    cord(
      parent,
      [
        [0.711 * s, 0.834, 0.587 * z - 0.034],
        [0.797 * Math.sin(q), 0.817, 0.665 * Math.cos(q) - 0.034],
        [0.89 * s, 0.83, 0.746 * z - 0.034],
      ],
      [0.004, 0.008, 0.003],
      '#ceb899',
      { steps: 6, sides: 5 },
    );
  }
  const line = [
    [0.965, 0.921, 0.788],
    [1.128, 0.842, 0.724],
    [1.262, 0.718, 0.635],
    [1.394, 0.558, 0.522],
    [1.488, 0.414, 0.395],
    [1.525, 0.303, 0.294],
  ];
  for (const [i, [y, rx, rz]] of line.entries()) {
    const count = [8, 6, 5, 4, 3, 2][i];
    for (let j = 0; j < count; j++) {
      const a = (TAU * (j + 0.32 * (i % 2) + 0.085 * i)) / count;
      const r = (i < 2 ? 0.079 : 0.07) * (1 + 0.24 * Math.sin(i * 4 + j * 5));
      const normal = new THREE.Vector3(
        Math.sin(a) / rx,
        0.53 + i * 0.28,
        Math.cos(a) / rz,
      ).normalize();
      const spot = oval(
        parent,
        '#fae7c8',
        [(rx + 0.002) * Math.sin(a), y, (rz + 0.003) * Math.cos(a) - 0.034 - 0.006 * i],
        [r, r * (0.83 + 0.13 * Math.cos(a)), 0.012],
        null,
        'soft',
        true,
      );
      spot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    }
  }
}
function crown(parent, c) {
  const n = 8;
  function edgeHeight(a) {
    const phase = ((a / TAU) * n) % 1;
    return 0.185 * Math.pow(Math.abs(2 * phase - 1), 1.18);
  }
  const rows = [
    [0.969, 0.651, 0.549, 0],
    [0.989, 0.688, 0.587, 0],
    [1.112, 0.661, 0.566, 0],
    [1.138, 0.663, 0.57, 0.82],
    [1.156, 0.678, 0.574, 1],
    [1.158, 0.651, 0.552, 1],
    [1.122, 0.64, 0.543, 0.69],
    [0.996, 0.647, 0.543, 0],
  ];
  mesh(
    parent,
    geometryGrid(n * 12, rows.length - 1, (u, v, j) => {
      const a = u * TAU,
        [y, rx, rz, w] = rows[j],
        h = edgeHeight(a);
      return [rx * Math.sin(a), y + w * h, rz * Math.cos(a) - 0.021];
    }),
    c,
    'metal',
  );
  ringAround(parent, 0.683, 0.585, 1.017, 0.016, pale(c, 0.4), -0.021, 'metal');
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n,
      gem = at(parent, 0.683 * Math.sin(a), 1.109, 0.581 * Math.cos(a) - 0.021, 0, a);
    const jewel = plate(
      gem,
      [
        [0, 0.061],
        [0.042, 0],
        [0, -0.061],
        [-0.042, 0],
      ],
      0.021,
      i % 2 ? '#8c80bf' : '#6ab4b4',
      { bevel: 0.006, surface: 'gloss' },
    );
    jewel.rotation.z = 0.025;
  }
}
function headband(parent, c, width = 0.031) {
  const points = [];
  for (let i = 0; i <= 28; i++) {
    const a = (PI * i) / 28;
    points.push([0.702 * Math.cos(a), 0.527 + 0.872 * Math.sin(a), -0.055 + 0.042 * Math.sin(a)]);
  }
  cord(parent, points, width, c, { steps: 40, sides: 7 });
}
function ears(parent, c) {
  headband(parent, dark(c, 0.24), 0.029);
  for (const s of [-1, 1]) {
    const ear = at(parent, s * 0.451, 1.297, -0.008, 0, s * 0.12, -s * 0.17);
    const shape = [
      [-0.175, -0.095],
      [0.138, -0.119],
      [0.157, -0.057],
      [0.125, 0.318],
      [0.096, 0.34],
      [-0.165, 0.029],
    ];
    const mirrored = shape.map(([x, y]) => [s * x, y]);
    plate(ear, mirrored, 0.103, c, { bevel: 0.025 });
    const inner = plate(
      ear,
      shape.map(([x, y]) => [s * (x * 0.65), y * 0.7 + 0.015]),
      0.013,
      tint(c, '#f3c0b4', 0.63),
      { bevel: 0.009 },
    );
    inner.position.z = 0.065;
  }
}
function visor(parent, c) {
  hatband(parent, 0.831, 0.707, 0.592, 0.112, c);
  ringAround(parent, 0.71, 0.593, 0.849, 0.009, pale(c, 0.38));
  capBill(parent, c, 0.857);
  for (const s of [-1, 1]) {
    const button = at(parent, s * 0.68, 0.884, 0.17, 0, s * 1.33);
    oval(button, GOLD, [0, 0, 0.015], [0.027, 0.027, 0.011], null, 'metal', true);
  }
}
function wreath(parent, c) {
  function petal(cluster, color, x, y, z, rx, ry, rz, angle = 0) {
    const leaf = mesh(cluster, new THREE.SphereGeometry(1, 8, 5), color);
    leaf.position.set(x, y, z);
    leaf.scale.set(rx, ry, rz);
    leaf.rotation.z = angle;
  }
  ringAround(
    parent,
    0.726,
    0.613,
    0.983,
    0.021,
    '#678862',
    -0.025,
    'soft',
    (a) => 0.038 * Math.sin(a - 0.5),
  );
  for (let i = 0; i < 13; i++) {
    const a = (TAU * i) / 13,
      z = 0.612 * Math.cos(a) - 0.025,
      y = 0.974 + 0.042 * Math.sin(a - 0.5);
    const flower = at(parent, 0.726 * Math.sin(a), y, z, -0.16, a, 0.25 * Math.sin(2 * a));
    const size = 0.056 + (i % 4 === 0 ? 0.016 : 0);
    for (let j = 0; j < 5; j++) {
      const q = (TAU * j) / 5;
      petal(
        flower,
        i % 3 === 0 ? CREAM : pale(c, (i % 2) * 0.16),
        size * 0.62 * Math.cos(q),
        size * 0.62 * Math.sin(q),
        0.012,
        size * 0.65,
        size * 0.48,
        0.016,
        q,
      );
    }
    petal(flower, '#e8af55', 0, 0, 0.032, size * 0.42, size * 0.42, 0.018);
    petal(flower, '#7ea27b', 0.054, -0.024, -0.006, 0.047, 0.019, 0.011, -0.45);
  }
}
function halo(parent, c) {
  const ring = at(parent, 0, 1.723, -0.035, 0.2, 0, -0.035);
  ringAround(ring, 0.526, 0.399, 0, 0.03, c, 0, 'metal');
  ringAround(ring, 0.513, 0.385, 0.014, 0.009, pale(c, 0.62), 0, 'metal');
  for (const [x, y, z, r] of [
    [-0.519, 0.044, 0.132, 0.06],
    [0.384, -0.038, 0.286, 0.039],
    [0.506, 0.036, -0.069, 0.028],
  ]) {
    const glint = at(ring, x, y, z, -0.17, 0);
    plate(glint, starPoints(r, 0.3, 4), 0.012, pale(c, 0.64), { bevel: 0.001, surface: 'gloss' });
  }
}
function flight(parent, c) {
  capShell(parent, c, 0.826);
  capSeams(parent, pale(c, 0.27));
  hatband(parent, 0.803, 0.718, 0.598, 0.079, dark(c, 0.43));
  for (const s of [-1, 1]) {
    const flap = at(parent, s * 0.672, 0.646, -0.013, 0.05, s * 1.37, -s * 0.079);
    const outline = [
      [-0.207, 0.251],
      [0.171, 0.237],
      [0.151, 0.119],
      [0.109, -0.106],
      [0.086, -0.225],
      [0.029, -0.267],
      [-0.067, -0.244],
      [-0.126, -0.143],
      [-0.179, 0.011],
    ];
    plate(flap, outline, 0.067, '#dfc6a3', { bevel: 0.025 });
    const cover = plate(
      flap,
      outline.map(([x, y]) => [x * 0.9, y * 0.925]),
      0.057,
      c,
      { bevel: 0.017 },
    );
    cover.position.z = 0.031;
    const disc = oval(
      flap,
      dark(c, 0.56),
      [0.012, -0.164, 0.072],
      [0.035, 0.035, 0.013],
      null,
      'metal',
      true,
    );
    disc.rotation.z = 0.17;
  }
  const front = at(parent, 0, 0.922, 0.575, -0.13);
  patch(front, pale(c, 0.33), [0, 0, 0], [0.235, 0.09, 0.02], 0.025);
  for (const s of [-1, 1])
    cord(
      front,
      [
        [0, 0.004, 0.014],
        [s * 0.04, 0.014, 0.018],
        [s * 0.08, 0.023, 0.014],
      ],
      0.007,
      '#e4cfaa',
      { steps: 5, sides: 5 },
    );
}
function bowMesh(parent, c, size = 1) {
  const bow = group(parent);
  bow.scale.setScalar(size);
  for (const s of [-1, 1]) {
    const wing = at(bow, s * 0.121, 0.018, -0.004, 0, s * 0.17, s * 0.11);
    const shape = [
      [-0.125, -0.018],
      [-0.092, -0.085],
      [0.085, -0.123],
      [0.118, -0.086],
      [0.126, 0.1],
      [0.106, 0.131],
      [-0.084, 0.069],
    ];
    plate(
      wing,
      shape.map(([x, y]) => [s * x, y]),
      0.055,
      c,
      { bevel: 0.02 },
    );
    cord(
      wing,
      [
        [-s * 0.083, 0.001, 0.041],
        [s * 0.002, 0.013, 0.043],
        [s * 0.074, 0.046, 0.038],
      ],
      [0.004, 0.01, 0.002],
      dark(c, 0.27),
      { steps: 6, sides: 5 },
    );
  }
  patch(bow, dark(c, 0.16), [0, 0.021, 0.022], [0.098, 0.126, 0.077], 0.037, [0, 0, -0.035]);
  return bow;
}
function ribbon(parent, c) {
  headband(parent, dark(c, 0.27), 0.021);
  const knot = at(parent, -0.425, 1.341, 0.102, -0.1, -0.28, 0.4);
  bowMesh(knot, c, 1.25);
  for (const s of [-1, 1]) {
    const tail = plate(
      knot,
      [
        [0, 0.02],
        [s * 0.07, 0.009],
        [s * 0.159, -0.184],
        [s * 0.094, -0.158],
        [s * 0.077, -0.216],
        [-s * 0.008, -0.032],
      ],
      0.028,
      dark(c, 0.11),
      { bevel: 0.008 },
    );
    tail.position.z = -0.03;
  }
}
function horns(parent, c) {
  headband(parent, dark(c, 0.53), 0.024);
  for (const s of [-1, 1]) {
    const horn = at(parent, s * 0.478, 1.245, -0.017, 0, 0, -s * 0.06);
    const rows = [
      [-0.077, 0.137, 0.131, 0, 0],
      [0, 0.141, 0.137, 0, 0],
      [0.097, 0.119, 0.117, -0.009, s * 0.035],
      [0.188, 0.087, 0.081, -0.042, s * 0.093],
      [0.26, 0.049, 0.048, -0.088, s * 0.141],
      [0.299, 0.02, 0.022, -0.126, s * 0.163],
      [0.305, 0.004, 0.005, -0.155, s * 0.164],
    ];
    profile(horn, rows, c, { segments: 24 });
    profile(
      horn,
      [
        [0.009, 0.143, 0.138, 0.0, s * 0.002],
        [0.022, 0.144, 0.139, -0.002, s * 0.005],
        [0.037, 0.137, 0.132, -0.002, s * 0.009],
      ],
      dark(c, 0.27),
      { segments: 24 },
    );
    profile(
      horn,
      [
        [0.082, 0.125, 0.124, -0.007, s * 0.032],
        [0.095, 0.124, 0.122, -0.009, s * 0.036],
        [0.103, 0.117, 0.116, -0.012, s * 0.042],
      ],
      pale(c, 0.16),
      { segments: 24 },
    );
  }
}
const headwearBuilders = {
  'club-cap': baseball,
  bucket,
  'trail-hat': trail,
  beret,
  spellhat: sorcerer,
  toadstool: mushroom,
  crown,
  'cat-ears': ears,
  'sun-visor': visor,
  flowers: wreath,
  halo,
  'aviator-cap': flight,
  'silk-bow': ribbon,
  horns,
};
const shortHair = new Set(['bald', 'buzz', 'cornrows', 'chignon']);
const fullHair = new Set(['curls', 'coils', 'quiff', 'victory', 'puffs', 'buns']);
const bands = new Set(['cat-ears', 'silk-bow', 'horns']);
const crownFits = {
  short: [-0.012, 0.96, 0.95],
  medium: [0.15, 1.025, 1.083],
  full: [0.209, 1.041, 1.095],
  afro: [0.375, 1.12, 1.138],
};
const flowerFits = {
  short: [0, 0.94, 0.93],
  medium: [0.033, 1.043, 1.111],
  full: [0.063, 1.086, 1.168],
  afro: [0.095, 1.224, 1.225],
};
export function drawHeadwear(head, id, color, hair = 'swoop') {
  const build = headwearBuilders[id];
  if (!build) return;
  let support = head;
  if (id === 'crown' || id === 'flowers') {
    let volume = 'medium';
    if (hair === 'afro') volume = 'afro';
    else if (shortHair.has(hair)) volume = 'short';
    else if (fullHair.has(hair)) volume = 'full';
    const [rise, width, depth] = (id === 'crown' ? crownFits : flowerFits)[volume];
    support = group(head, 0, rise, 0);
    support.scale.set(width, 1, depth);
  } else if (id === 'halo') {
    const rise =
      hair === 'mohawk' || hair === 'topknot'
        ? 0.31
        : hair === 'afro' || fullHair.has(hair)
          ? 0.16
          : 0;
    support = group(head, 0, rise, 0);
  } else if (bands.has(id)) {
    if (hair === 'afro') {
      support = group(head, 0, 0.19, 0.014);
      support.scale.set(1.1, 1, 1.06);
    } else if (shortHair.has(hair)) {
      support = group(head, 0, hair === 'bald' ? -0.088 : -0.06, 0);
      support.scale.x = 0.975;
    }
  }
  build(support, color);
}

function smoothOutline(points, steps = 42) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(p[0], p[1], 0)),
    true,
    'catmullrom',
    0.35,
  );
  return Array.from({ length: steps }, (_, i) => {
    const p = curve.getPoint(i / steps);
    return [p.x, p.y];
  });
}
function eyewire(head, s, c, thickness = 0.014) {
  const pts = [
    [s * 0.45, 0.619, 0.54],
    [s * 0.544, 0.622, 0.451],
    [s * 0.644, 0.62, 0.294],
    [s * 0.697, 0.603, 0.085],
    [s * 0.684, 0.55, -0.039],
  ];
  cord(head, pts, thickness, c, { sides: 7, steps: 16, surface: 'metal' });
  cord(head, pts.slice(-3), [thickness, thickness * 1.32, thickness * 0.76], dark(c, 0.38), {
    sides: 7,
    steps: 9,
  });
}
function noseBridge(head, c, high = false) {
  const h = high ? 0.04 : 0;
  cord(
    head,
    [
      [-0.111, 0.589 + h, 0.593],
      [-0.067, 0.619 + h, 0.625],
      [0, 0.637 + h, 0.631],
      [0.067, 0.619 + h, 0.625],
      [0.111, 0.589 + h, 0.593],
    ],
    0.013,
    c,
    { steps: 13, sides: 7, surface: 'metal' },
  );
}
function lensAnchor(head, s) {
  return at(head, s * 0.258, 0.579, faceZ(0.258, 0.579) + 0.09, 0, s * 0.29, s * 0.015);
}
function lensFrame(
  anchor,
  outline,
  c,
  { openX = 0.85, openY = 0.81, tinted = null, wire = false } = {},
) {
  const hole = outline.map(([x, y]) => [x * openX, y * openY]);
  plate(anchor, outline, wire ? 0.014 : 0.025, c, {
    bevel: wire ? 0.002 : 0.0035,
    surface: wire ? 'metal' : 'gloss',
    hole,
  });
  if (tinted) {
    const glass = plate(
      anchor,
      outline.map(([x, y]) => [x * 0.961, y * 0.957]),
      0.01,
      tinted,
      { bevel: 0.002, surface: 'gloss' },
    );
    glass.position.z = -0.008;
    cord(
      anchor,
      [
        [-0.111, 0.034, 0.003],
        [-0.087, 0.063, 0.008],
        [-0.044, 0.076, 0.011],
      ],
      [0.002, 0.007, 0.001],
      tint(tinted, '#def5ef', 0.57),
      { steps: 9, sides: 5, surface: 'gloss' },
    );
  }
}
function heartPoints(w, h) {
  const out = [];
  for (let i = 0; i < 46; i++) {
    const t = (TAU * i) / 46,
      sy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    out.push([w * Math.sin(t) ** 3, (h * (sy + 2)) / 17]);
  }
  return out;
}
function traditionalGlasses(head, id, c) {
  const metal = id === 'round' || id === 'aviators';
  for (const side of [-1, 1]) {
    const lens = lensAnchor(head, side);
    let shape, options;
    switch (id) {
      case 'round':
        shape = ellipsePoints(0.174, 0.17);
        options = { openX: 0.896, openY: 0.885, wire: true };
        break;
      case 'square':
        shape = ellipsePoints(0.206, 0.142, 0.48, 40);
        options = { openX: 0.842, openY: 0.786 };
        break;
      case 'cat-eye':
        shape = smoothOutline([
          [-0.178, 0.01],
          [-0.131, 0.085],
          [-0.014, 0.119],
          [0.102, 0.137],
          [0.225, 0.18],
          [0.215, 0.114],
          [0.159, -0.049],
          [0.05, -0.119],
          [-0.075, -0.109],
          [-0.157, -0.059],
        ]).map(([x, y]) => [x * side, y]);
        options = { openX: 0.805, openY: 0.75 };
        break;
      case 'aviators':
        shape = smoothOutline([
          [-0.159, 0.083],
          [-0.125, 0.123],
          [-0.035, 0.146],
          [0.096, 0.14],
          [0.185, 0.08],
          [0.187, -0.014],
          [0.112, -0.123],
          [0.027, -0.166],
          [-0.063, -0.162],
          [-0.128, -0.1],
        ]).map(([x, y]) => [x * side, y]);
        options = { openX: 0.91, openY: 0.903, tinted: tint('#464655', c, 0.11), wire: true };
        break;
      case 'star-glasses':
        shape = starPoints(0.205, 0.55, 5);
        options = { openX: 0.79, openY: 0.79, tinted: tint('#534357', c, 0.12) };
        break;
      case 'heart-glasses':
        shape = heartPoints(0.197, 0.151);
        options = { openX: 0.79, openY: 0.78, tinted: tint('#694253', c, 0.14) };
        break;
      case 'cinema':
        shape = ellipsePoints(0.196, 0.129, 0.49, 36);
        options = { openX: 0.807, openY: 0.758, tinted: side < 0 ? '#bb5056' : '#3f9caf' };
        break;
    }
    lensFrame(lens, shape, c, options);
    eyewire(head, side, metal ? dark(c, 0.13) : c, metal ? 0.014 : 0.019);
    if (!metal && id !== 'star-glasses' && id !== 'heart-glasses') {
      oval(
        lens,
        pale(c, 0.63),
        [side * 0.174, 0.05, 0.014],
        [0.012, 0.01, 0.007],
        null,
        'metal',
        true,
      );
    }
    if (id === 'cat-eye') {
      const corner = at(lens, side * 0.163, 0.106, 0.015);
      plate(corner, starPoints(0.027, 0.31, 4), 0.004, pale(c, 0.65), {
        bevel: 0.001,
        surface: 'metal',
      });
    }
  }
  noseBridge(head, c);
  if (id === 'aviators')
    cord(
      head,
      [
        [-0.13, 0.68, 0.592],
        [-0.056, 0.694, 0.601],
        [0.056, 0.694, 0.601],
        [0.13, 0.68, 0.592],
      ],
      0.009,
      c,
      { steps: 11, sides: 7, surface: 'metal' },
    );
}
function strapAround(parent, color, height, width, tilt = 0) {
  mesh(
    parent,
    geometryGrid(48, 4, (u, v, j) => {
      const a = u * TAU;
      const edge = [0.004, 0.012, 0.014, 0.012, 0.004][j],
        dy = [-0.5, -0.4, 0, 0.4, 0.5][j] * width;
      return [
        (0.686 + edge) * Math.sin(a),
        height + dy + tilt * Math.sin(a),
        (0.584 + edge) * Math.cos(a) - 0.005,
      ];
    }),
    color,
  );
}
function wrapGlasses(parent, c) {
  strapAround(parent, dark(c, 0.58), 0.59, 0.085);
  const width = 0.56;
  function band(low, high, front, color, surface) {
    const g = geometryGrid(
      36,
      3,
      (u, v) => {
        const x = (u * 2 - 1) * width,
          bend = Math.abs(x / width);
        const y = 0.579 + Math.sin(bend * PI * 0.6) * 0.042 + low * (1 - v) + high * v;
        return [x, y, faceZ(x, y) + 0.089 + front + 0.014 * Math.cos((bend * PI) / 2)];
      },
      false,
    );
    return mesh(parent, g, color, surface);
  }
  band(-0.105, 0.103, 0, dark(c, 0.54), 'gloss');
  band(0.072, 0.117, 0.006, c, 'metal');
  band(-0.105, -0.087, 0.005, pale(c, 0.24), 'metal');
  for (const side of [-1, 1]) {
    const wing = at(parent, side * 0.54, 0.636, 0.452, 0, side * 0.82, -side * 0.05);
    patch(wing, dark(c, 0.32), [0, -0.016, 0], [0.116, 0.162, 0.048], 0.034);
    patch(wing, pale(c, 0.33), [0, 0, 0.028], [0.068, 0.02, 0.007], 0.006);
    eyewire(parent, side, dark(c, 0.42), 0.026);
  }
  cord(
    parent,
    [
      [-0.378, 0.589, 0.582],
      [-0.295, 0.61, 0.613],
      [-0.194, 0.622, 0.636],
    ],
    [0.002, 0.01, 0.001],
    pale(c, 0.59),
    { steps: 10, sides: 6 },
  );
}
function onePatch(parent, c) {
  strapAround(parent, dark(c, 0.32), 0.69, 0.053, 0.158);
  const eye = lensAnchor(parent, -1);
  eye.rotation.z = -0.1;
  const p = smoothOutline(
    [
      [-0.179, 0.074],
      [-0.12, 0.125],
      [0.015, 0.138],
      [0.154, 0.091],
      [0.171, 0.024],
      [0.103, -0.092],
      [0, -0.139],
      [-0.102, -0.112],
      [-0.166, -0.047],
    ],
    34,
  );
  plate(eye, p, 0.036, c, { bevel: 0.012 });
  const stitched = p.map(([x, y]) => [x * 0.84, y * 0.8, 0.029]);
  loop(eye, stitched, 0.004, pale(c, 0.28), 'soft', 36);
  oval(eye, pale(c, 0.32), [-0.137, 0.069, 0.031], [0.014, 0.014, 0.006], null, 'metal', true);
}
function monocle(parent, c) {
  const eye = lensAnchor(parent, 1);
  ringXY(eye, 0.157, 0.154, 0.014, c);
  const tab = at(eye, 0.122, -0.108, 0.005);
  oval(tab, c, [0, 0, 0], [0.033, 0.024, 0.021], null, 'metal', true);
  cord(
    parent,
    [
      [0.376, 0.466, 0.583],
      [0.466, 0.385, 0.51],
      [0.525, 0.272, 0.409],
      [0.605, 0.252, 0.289],
      [0.695, 0.341, 0.118],
      [0.7, 0.466, 0.046],
    ],
    0.0065,
    c,
    { steps: 25, sides: 6, surface: 'metal' },
  );
  cord(
    eye,
    [
      [-0.116, 0.064, 0],
      [-0.094, 0.096, 0.004],
      [-0.061, 0.119, 0.003],
    ],
    [0.002, 0.005, 0.001],
    pale(c, 0.52),
    { steps: 7, sides: 5 },
  );
}
function workshopGoggles(parent, c) {
  strapAround(parent, dark(c, 0.47), 0.593, 0.111);
  for (const side of [-1, 1]) {
    const anchor = lensAnchor(parent, side);
    const outline = ellipsePoints(0.211, 0.177, 1, 36);
    plate(anchor, outline, 0.055, dark(c, 0.44), { bevel: 0.014 });
    const rim = at(anchor, 0, 0, 0.044);
    lensFrame(rim, ellipsePoints(0.19, 0.163), c, {
      openX: 0.81,
      openY: 0.82,
      tinted: tint('#496776', c, 0.18),
      wire: false,
    });
    for (const a of [0.36, 2.78, 3.5, 5.92]) {
      oval(
        rim,
        pale(c, 0.62),
        [0.169 * Math.cos(a), 0.139 * Math.sin(a), 0.017],
        [0.012, 0.012, 0.007],
        null,
        'metal',
        true,
      );
    }
    const clip = at(parent, side * 0.491, 0.59, 0.474, 0, side * 0.55);
    patch(clip, c, [0, 0, 0], [0.094, 0.139, 0.042], 0.026);
  }
  cord(
    parent,
    [
      [-0.087, 0.609, 0.607],
      [-0.04, 0.642, 0.648],
      [0, 0.65, 0.652],
      [0.04, 0.642, 0.648],
      [0.087, 0.609, 0.607],
    ],
    0.03,
    dark(c, 0.32),
    { steps: 10, sides: 7 },
  );
}
export function drawEyewear(head, id, color) {
  switch (id) {
    case 'wrap-visor':
      wrapGlasses(head, color);
      break;
    case 'eye-patch':
      onePatch(head, color);
      break;
    case 'monocle':
      monocle(head, color);
      break;
    case 'goggles':
      workshopGoggles(head, color);
      break;
    case 'round':
    case 'square':
    case 'cat-eye':
    case 'aviators':
    case 'star-glasses':
    case 'heart-glasses':
    case 'cinema':
      traditionalGlasses(head, id, color);
      break;
  }
}

function jewel(parent, color, pos, radius) {
  const gem = mesh(parent, new THREE.OctahedronGeometry(radius, 0), color, 'gloss');
  gem.scale.set(1, 1.18, 0.66);
  gem.position.fromArray(pos);
  gem.rotation.y = PI / 4;
  return gem;
}
function earPin(anchor, c) {
  oval(anchor, pale(c, 0.28), [0, 0, 0.004], [0.036, 0.036, 0.027], null, 'metal', true);
  oval(anchor, c, [0, 0, 0.025], [0.023, 0.023, 0.014], null, 'gloss', true);
}
function crescentPoints() {
  const shape = new THREE.Shape();
  shape.moveTo(0.053, 0.091);
  shape.bezierCurveTo(-0.069, 0.121, -0.126, -0.017, -0.065, -0.077);
  shape.bezierCurveTo(-0.031, -0.113, 0.044, -0.109, 0.089, -0.056);
  shape.bezierCurveTo(0.018, -0.093, -0.047, -0.032, -0.039, 0.035);
  shape.bezierCurveTo(-0.033, 0.067, 0.002, 0.095, 0.053, 0.091);
  return shape.getPoints(9).map((p) => [p.x, p.y]);
}
function drawEar(anchor, id, c, side) {
  if (id === 'studs') {
    oval(anchor, pale(c, 0.59), [0, -0.002, 0.006], [0.066, 0.068, 0.027], null, 'metal', true);
    jewel(anchor, c, [0, 0, 0.023], 0.064);
    return;
  }
  if (id === 'cuffs') {
    const pos = at(anchor, side * 0.002, 0.042, -0.006, 0, side * 0.58, side * 0.28);
    for (const [x, y, r] of [
      [0, 0.014, 0.062],
      [side * 0.014, 0.069, 0.054],
      [side * 0.015, 0.114, 0.043],
    ]) {
      const hoop = at(pos, x, y, 0, 0.72, side * 0.18);
      ringXY(hoop, r, r * 0.7, 0.012, c);
    }
    earPin(anchor, c);
    return;
  }
  earPin(anchor, id === 'pearl-drops' ? GOLD : c);
  if (id === 'hoops') {
    const hoop = at(anchor, side * 0.022, -0.099, 0.008, 0, side * 0.3, side * 0.09);
    ringXY(hoop, 0.067, 0.099, 0.015, c);
    return;
  }
  const metal = id === 'bolts' || id === 'star-drops' || id === 'pearl-drops' ? GOLD : SILVER;
  const jump = at(anchor, 0, -0.044, 0.017, 0, side * 0.13);
  ringXY(jump, 0.02, 0.031, 0.007, metal);
  const drop = at(anchor, side * 0.008, -0.143, 0.017, -0.04, side * 0.1, side * 0.08);
  switch (id) {
    case 'star-drops':
      plate(drop, starPoints(0.089, 0.47), 0.02, c, { bevel: 0.005, surface: 'metal' });
      plate(at(drop, 0, 0, 0.017), starPoints(0.039, 0.45), 0.005, pale(c, 0.44), {
        bevel: 0.001,
        surface: 'metal',
      });
      break;
    case 'pearl-drops':
      profile(
        drop,
        [
          [-0.11, 0.003, 0.003],
          [-0.098, 0.037, 0.03],
          [-0.074, 0.055, 0.049],
          [-0.027, 0.057, 0.051],
          [0.025, 0.04, 0.033],
          [0.069, 0.017, 0.016],
          [0.078, 0.006, 0.006],
        ],
        c,
        { segments: 21, surface: 'gloss' },
      );
      oval(drop, GOLD, [0, 0.066, 0], [0.023, 0.023, 0.018], null, 'metal', true);
      break;
    case 'bolts':
      plate(
        drop,
        [
          [-0.014, 0.088],
          [0.056, 0.085],
          [0.017, 0.018],
          [0.062, 0.018],
          [-0.053, -0.128],
          [-0.019, -0.028],
          [-0.066, -0.025],
        ],
        0.026,
        c,
        { bevel: 0.006, surface: 'metal' },
      );
      break;
    case 'tassels': {
      oval(drop, metal, [0, 0.06, 0], [0.037, 0.041, 0.029], null, 'metal', true);
      for (let k = 0; k < 7; k++) {
        const a = (TAU * k) / 7;
        cord(
          drop,
          [
            [0.018 * Math.sin(a), 0.041, 0.015 * Math.cos(a)],
            [0.03 * Math.sin(a), -0.017, 0.023 * Math.cos(a)],
            [0.042 * Math.sin(a), -0.102 - 0.02 * Math.cos(a * 2), 0.029 * Math.cos(a)],
          ],
          [0.01, 0.014, 0.006],
          k % 3 === 0 ? pale(c, 0.2) : c,
          { steps: 6, sides: 5 },
        );
      }
      break;
    }
    case 'crescents': {
      const moon = plate(drop, crescentPoints(), 0.024, c, { bevel: 0.0035, surface: 'metal' });
      moon.rotation.z = -side * 0.17;
      break;
    }
  }
}
export function drawEarrings(head, id, color) {
  if (!id || id === 'none') return;
  for (const side of [-1, 1]) {
    const ear = at(head, side * 0.708, 0.395, 0.086, 0, side * 0.34, -side * 0.035);
    drawEar(ear, id, color, side);
  }
}

function neckBand(chest, c, rx = 0.231, rz = 0.185) {
  profile(
    chest,
    [
      [0.832, rx * 0.97, rz * 0.97, 0.008],
      [0.85, rx, rz, 0.011],
      [0.901, rx * 0.98, rz * 0.97, 0.008],
      [0.911, rx * 0.93, rz * 0.91, 0.007],
    ],
    c,
    { segments: 36 },
  );
}
function necklacePoint(a, drop) {
  const front = Math.max(0, Math.cos(a)),
    s = Math.sin(a);
  return [
    (0.257 + 0.04 * front) * s,
    0.911 - drop * front ** 1.42 - 0.054 * s * s,
    (0.203 + 0.064 * front) * Math.cos(a) + 0.013,
  ];
}
function chain(chest, drop, c, width = 0.01) {
  const points = Array.from({ length: 40 }, (_, i) => necklacePoint((TAU * i) / 40, drop));
  loop(chest, points, width, c, 'metal', 48);
  return [0, 0.911 - drop, 0.28];
}
function bandana(chest, c) {
  const pleat = geometryGrid(48, 6, (u, v) => {
    const a = u * TAU,
      f = Math.max(0, Math.cos(a)),
      outer = 0.774 - 0.251 * f ** 7 + 0.013 * Math.cos(3 * a);
    const rx = 0.253 + (1 - v) * (0.054 + 0.034 * f),
      rz = 0.19 + (1 - v) * (0.044 + 0.06 * f);
    return [
      rx * Math.sin(a),
      outer + (0.941 - outer) * v,
      (rz + 0.005 * Math.sin(v * PI * 2 + 2 * a)) * Math.cos(a) + 0.01,
    ];
  });
  mesh(chest, pleat, c);
  neckBand(chest, pale(c, 0.1), 0.253, 0.199);
  const hem = [];
  for (let i = 0; i < 44; i++) {
    const a = (TAU * i) / 44,
      f = Math.max(0, Math.cos(a));
    hem.push([
      (0.308 + 0.034 * f) * Math.sin(a),
      0.785 - 0.238 * f ** 7 + 0.013 * Math.cos(3 * a),
      (0.237 + 0.06 * f) * Math.cos(a) + 0.012,
    ]);
  }
  loop(chest, hem, 0.006, pale(c, 0.5), 'soft', 58);
  for (const [x, y, sz] of [
    [-0.119, 0.75, 0.016],
    [0.033, 0.665, 0.014],
    [0.143, 0.808, 0.015],
    [-0.045, 0.819, 0.014],
  ]) {
    const motif = at(chest, x, y, 0.287 - 0.03 * Math.abs(x / 0.15), -0.2, x * 0.62);
    plate(motif, starPoints(sz, 0.44, 4), 0.003, pale(c, 0.51), { bevel: 0 });
  }
  const knot = at(chest, -0.114, 0.868, -0.193, 0, PI, -0.3);
  bowMesh(knot, c, 0.41);
}
function scarf(chest, c) {
  const rows = [
    [0.793, 0.23, 0.174],
    [0.817, 0.272, 0.211],
    [0.849, 0.28, 0.216],
    [0.885, 0.264, 0.206],
    [0.92, 0.258, 0.202],
    [0.952, 0.224, 0.176],
    [0.961, 0.19, 0.153],
  ];
  profile(
    chest,
    rows.map(([y, x, z]) => [y, x, z, 0.007]),
    c,
    { segments: 42 },
  );
  const seam = [];
  for (let i = 0; i < 40; i++) {
    const a = (TAU * i) / 40;
    seam.push([0.27 * Math.sin(a), 0.866 + 0.027 * Math.sin(a + 0.3), 0.211 * Math.cos(a) + 0.009]);
  }
  loop(chest, seam, 0.009, dark(c, 0.27), 'soft', 46);
  const tail = (side, long) => {
    const q = at(chest, side * 0.109, 0.813, 0.199, 0, side * 0.23, side * 0.16);
    const outline = [
      [-0.068, 0.035],
      [0.075, 0.046],
      [0.085, -0.115],
      [0.062, -long],
      [0.016, -long - 0.024],
      [-0.044, -long - 0.018],
      [-0.083, -long + 0.007],
      [-0.063, -0.137],
    ];
    const scarfTail = plate(q, outline, 0.042, c, { bevel: 0.009 });
    scarfTail.rotation.x = -0.24;
    const baseZ = 0.024 + long * 0.23;
    patch(
      q,
      pale(c, 0.43),
      [0.002, -long + 0.032, baseZ - 0.004],
      [0.126, 0.022, 0.006],
      0.003,
      [-0.24, 0, 0],
    );
    for (const x of [-0.043, -0.015, 0.014, 0.042]) {
      cord(
        q,
        [
          [x, -long + 0.002, baseZ - 0.017],
          [x + side * 0.005, -long - 0.034, baseZ - 0.013],
          [x + side * 0.008, -long - 0.05, baseZ - 0.012],
        ],
        0.008,
        pale(c, 0.28),
        { steps: 5, sides: 5 },
      );
    }
  };
  tail(-1, 0.365);
  tail(1, 0.214);
}
function bowTie(chest, c) {
  neckBand(chest, dark(c, 0.3));
  const bow = at(chest, 0, 0.862, 0.218, -0.13, 0, -0.035);
  bowMesh(bow, c, 0.82);
}
function silkTie(chest, c) {
  neckBand(chest, dark(c, 0.38));
  const path = [
    [0.293, 0.012, 0.273],
    [0.367, 0.064, 0.278],
    [0.635, 0.041, 0.275],
    [0.752, 0.032, 0.24],
    [0.813, 0.03, 0.209],
  ];
  // Each section lies at the depth of the upper garment, so the tie drapes against it.
  const g = geometryGrid(
    4,
    path.length - 1,
    (u, v, j) => {
      const [y, width, z] = path[j],
        x = (u * 2 - 1) * width;
      return [x, y, z + 0.011 * (1 - Math.abs(2 * u - 1))];
    },
    false,
  );
  mesh(chest, g, c);
  for (const side of [-1, 1])
    cord(
      chest,
      path.map(([y, width, z]) => [side * width, y, z]),
      0.0045,
      dark(c, 0.2),
      { steps: 13, sides: 5 },
    );
  const knot = at(chest, 0, 0.839, 0.22, -0.21);
  plate(
    knot,
    [
      [-0.059, 0.042],
      [0.057, 0.042],
      [0.043, -0.009],
      [0.022, -0.04],
      [-0.019, -0.04],
      [-0.041, -0.012],
    ],
    0.047,
    dark(c, 0.15),
    { bevel: 0.007 },
  );
  for (const y of [0.424, 0.483]) {
    const q = at(chest, 0, y, 0.288);
    patch(q, pale(c, 0.32), [0, 0, 0], [0.085, 0.015, 0.004], 0.002, [0, 0, 0.32]);
  }
}
function dogTags(chest, c) {
  const pos = chain(chest, 0.359, pale(c, 0.28), 0.0095);
  const hanger = at(chest, pos[0], pos[1] - 0.014, pos[2], -0.06);
  ringXY(hanger, 0.022, 0.026, 0.006, SILVER);
  for (const side of [-1, 1]) {
    const tag = at(hanger, side * 0.039, -0.086, side * 0.013, 0, side * 0.08, side * 0.25);
    patch(
      tag,
      side < 0 ? dark(c, 0.24) : c,
      [0, 0, 0],
      [0.089, 0.147, 0.015],
      0.021,
      null,
      'metal',
    );
    oval(tag, INK, [0, 0.051, 0.012], [0.008, 0.009, 0.004], null, 'soft', true);
    for (let i = 0; i < 2; i++)
      patch(
        tag,
        pale(c, 0.5),
        [-0.003, -0.007 - i * 0.019, 0.011],
        [0.052 - i * 0.012, 0.006, 0.003],
        0.001,
      );
  }
}
function pendant(chest, c) {
  const p = chain(chest, 0.324, GOLD, 0.008);
  const setting = at(chest, p[0], p[1] - 0.046, p[2] + 0.008);
  ringXY(at(setting, 0, 0.026, 0), 0.02, 0.03, 0.006, GOLD);
  const gem = jewel(setting, c, [0, -0.068, 0.004], 0.08);
  gem.scale.set(0.86, 1.29, 0.5);
  const edge = plate(
    setting,
    [
      [0, 0.041],
      [0.05, -0.023],
      [0.03, -0.031],
      [0, -0.005],
      [-0.031, -0.032],
      [-0.051, -0.023],
    ],
    0.018,
    GOLD,
    { bevel: 0.003, surface: 'metal' },
  );
  edge.position.set(0, -0.011, 0.026);
}
function beadCollar(chest, c) {
  const drop = 0.181;
  chain(chest, drop, dark(c, 0.39), 0.007);
  for (let i = 0; i < 22; i++) {
    const a = (TAU * i) / 22,
      p = necklacePoint(a, drop),
      r = 0.026 + 0.011 * Math.max(0, Math.cos(a));
    const shade = i % 5 === 0 ? CREAM : i % 2 === 0 ? pale(c, 0.25) : c;
    oval(chest, shade, p, [r, r * 0.95, r], null, 'gloss', true);
  }
}
function locket(chest, c) {
  const p = chain(chest, 0.311, dark(c, 0.24), 0.009);
  const mount = at(chest, p[0], p[1] - 0.1, p[2] + 0.012, -0.05);
  ringXY(at(mount, 0, 0.079, 0), 0.018, 0.028, 0.006, GOLD);
  oval(mount, c, [0, 0, 0], [0.08, 0.08, 0.025], null, 'metal');
  oval(mount, '#ece2c1', [0, 0, 0.022], [0.061, 0.061, 0.009], null, 'soft', true);
  ringXY(at(mount, 0, 0, 0.023), 0.066, 0.066, 0.006, pale(c, 0.32));
  const needle = at(mount, 0, 0, 0.033, 0, 0, -0.47);
  plate(
    needle,
    [
      [0, 0.05],
      [0.017, 0],
      [0, -0.044],
      [-0.016, 0],
    ],
    0.006,
    dark(c, 0.57),
    { bevel: 0.001 },
  );
  plate(
    at(needle, 0, 0.024, 0.004),
    [
      [0, 0.025],
      [0.016, -0.024],
      [-0.016, -0.024],
    ],
    0.003,
    '#c77a68',
    { bevel: 0.0005 },
  );
}
const neckwearBuilders = {
  bandana,
  scarf,
  'bow-tie': bowTie,
  tie: silkTie,
  tags: dogTags,
  crystal: pendant,
  beads: beadCollar,
  compass: locket,
};
export function drawNeckwear(chest, id, color) {
  neckwearBuilders[id]?.(chest, color);
}
