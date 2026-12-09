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
  strand,
  cord,
  geometryGrid,
  signedPow,
  tint,
  dark,
  pale,
} from './model-kit.js';

export const extraOutfits = [
  { id: 'varsity', name: 'Varsity jacket', color: '#a64f68' },
  { id: 'denim', name: 'Denim trucker', color: '#6696ae' },
  { id: 'breton', name: 'Breton stripes', color: '#374f75' },
  { id: 'blazer', name: 'Tailored blazer', color: '#586481' },
  { id: 'overalls', name: 'Workshop bib', color: '#628e9a' },
  { id: 'wrap', name: 'Kimono wrap', color: '#af6891' },
  { id: 'poncho', name: 'Mesa poncho', color: '#c9844d' },
  { id: 'track', name: 'Relay track top', color: '#48a1ad' },
  { id: 'knight', name: 'Plate armor', color: '#8599b3' },
  { id: 'spacesuit', name: 'EVA suit', color: '#e5dfc9' },
  { id: 'sailor', name: 'Sailor blouse', color: '#e8dec8' },
  { id: 'cableknit', name: 'Cable sweater', color: '#91a887' },
  { id: 'crop', name: 'Raglan crop', color: '#cc91b4' },
  { id: 'moto', name: 'Moto jacket', color: '#4e4858' },
  { id: 'slicker', name: 'Rain slicker', color: '#e3ac45' },
  { id: 'folk', name: 'Embroidered tunic', color: '#a05f74' },
  { id: 'turtleneck', name: 'Rib turtleneck', color: '#b67a53' },
  { id: 'jersey', name: 'Court jersey', color: '#6795bb' },
  { id: 'blouse', name: 'Ribbon blouse', color: '#d1a5c3' },
  { id: 'ranger', name: 'Trail scout', color: '#949666' },
  { id: 'chef', name: 'Chef jacket', color: '#e2ddd0' },
  { id: 'bowling', name: 'Bowling shirt', color: '#d58879' },
  { id: 'mage', name: 'Astral robe', color: '#786299' },
  { id: 'western', name: 'Western fringe', color: '#ad7956' },
];

const ivory = '#f4e6ca',
  navy = '#344259',
  brass = '#d6ae6d',
  silver = '#c9c6bd';
const tight = [
  [0.01, 0.298, 0.191],
  [0.035, 0.324, 0.207],
  [0.19, 0.327, 0.207],
  [0.38, 0.347, 0.216],
  [0.6, 0.373, 0.222],
  [0.71, 0.351, 0.203],
  [0.805, 0.257, 0.164],
  [0.844, 0.155, 0.121],
];
const shirt = [
  [-0.025, 0.319, 0.197],
  [-0.009, 0.354, 0.215],
  [0.151, 0.363, 0.226],
  [0.386, 0.371, 0.231],
  [0.59, 0.385, 0.23],
  [0.709, 0.369, 0.213],
  [0.787, 0.31, 0.18],
  [0.844, 0.167, 0.129],
];
const jacket = [
  [-0.04, 0.322, 0.2],
  [-0.018, 0.359, 0.225],
  [0.115, 0.379, 0.237],
  [0.288, 0.39, 0.241],
  [0.54, 0.405, 0.246],
  [0.669, 0.397, 0.232],
  [0.749, 0.361, 0.215],
  [0.816, 0.28, 0.172],
  [0.861, 0.171, 0.135],
];
const longCoat = [
  [-0.165, 0.415, 0.246],
  [-0.147, 0.435, 0.253],
  [0.02, 0.412, 0.251],
  [0.226, 0.381, 0.235],
  [0.428, 0.378, 0.232],
  [0.605, 0.398, 0.236],
  [0.719, 0.37, 0.211],
  [0.801, 0.281, 0.176],
  [0.853, 0.171, 0.133],
];
const blouse = [
  [0.004, 0.302, 0.189],
  [0.031, 0.343, 0.213],
  [0.115, 0.351, 0.222],
  [0.2, 0.373, 0.238],
  [0.35, 0.393, 0.25],
  [0.54, 0.391, 0.244],
  [0.678, 0.375, 0.224],
  [0.764, 0.327, 0.195],
  [0.837, 0.174, 0.14],
];
const uniform = [
  [-0.041, 0.332, 0.204],
  [-0.017, 0.361, 0.225],
  [0.214, 0.375, 0.235],
  [0.45, 0.383, 0.24],
  [0.64, 0.392, 0.233],
  [0.733, 0.368, 0.212],
  [0.805, 0.267, 0.171],
  [0.854, 0.172, 0.133],
];
const elongated = [
  [-0.18, 0.392, 0.228],
  [-0.16, 0.407, 0.238],
  [0.005, 0.386, 0.23],
  [0.267, 0.338, 0.216],
  [0.451, 0.352, 0.229],
  [0.652, 0.384, 0.229],
  [0.759, 0.34, 0.2],
  [0.837, 0.174, 0.135],
];
const jersey = [
  [-0.032, 0.33, 0.201],
  [-0.01, 0.354, 0.215],
  [0.226, 0.356, 0.226],
  [0.496, 0.364, 0.227],
  [0.626, 0.339, 0.21],
  [0.717, 0.302, 0.187],
  [0.785, 0.261, 0.163],
  [0.829, 0.18, 0.137],
];

function cloth(root, rows, color, power = 0.9, surface = 'soft') {
  const [first, ...rest] = rows;
  const last = rows[rows.length - 1];
  const capped = [
    [first[0] - 0.004, 0.012, 0.011],
    first,
    ...rest,
    [last[0] - 0.004, last[1] * 0.76, last[2] * 0.76],
    [last[0] - 0.011, 0.018, 0.018],
  ];
  profile(root, capped, color, { power, surface, segments: 32 });
  return { root, rows, color, power };
}
function section(rows, y) {
  if (y <= rows[0][0]) return rows[0];
  for (let i = 1; i < rows.length; i++) {
    const [b, rxB, rzB] = rows[i];
    if (y <= b) {
      const [a, rxA, rzA] = rows[i - 1],
        t = (y - a) / (b - a);
      return [y, rxA + (rxB - rxA) * t, rzA + (rzB - rzA) * t];
    }
  }
  return rows[rows.length - 1];
}
function surfacePoint(s, x, y, side = 1, lift = 0.006) {
  const [, rx, rz] = section(s.rows, y),
    exponent = 2 / s.power;
  const curve = Math.max(0.002, 1 - Math.pow(Math.abs(x / rx), exponent));
  return [x, y, side * (rz * Math.pow(curve, 1 / exponent) + lift)];
}
function stripe(s, low, high, color, bulge = 0.006) {
  const from = section(s.rows, low),
    to = section(s.rows, high);
  const rows = [
    [low, from[1], from[2]],
    ...s.rows.filter((row) => row[0] > low && row[0] < high),
    [high, to[1], to[2]],
  ];
  profile(
    s.root,
    rows.map(([y, x, z]) => [y, x + bulge, z + bulge]),
    color,
    { power: s.power, segments: 36 },
  );
}
function seam(s, points, color, width = 0.008, side = 1, lift = 0.009) {
  return cord(
    s.root,
    points.map(([x, y]) => surfacePoint(s, x, y, side, lift)),
    width,
    color,
    { steps: Math.max(6, points.length * 2), sides: 6, out: [0, 0, side] },
  );
}

// Panels are triangulated on the garment's curved surface. Subdivision keeps a
// broad lapel, bib or yoke flush around the sides without floating at its tips.
function inset(s, points, color, { side = 1, lift = 0.012, surface = 'soft' } = {}) {
  const contour = points.map(([x, y]) => new THREE.Vector2(x, y)),
    indices = THREE.ShapeUtils.triangulateShape(contour, []);
  const vertices = [],
    normals = [];
  const normal = (x, y) => {
    const dzdx =
      (surfacePoint(s, x + 0.001, y, side, lift)[2] -
        surfacePoint(s, x - 0.001, y, side, lift)[2]) /
      0.002;
    const dzdy =
      (surfacePoint(s, x, y + 0.001, side, lift)[2] -
        surfacePoint(s, x, y - 0.001, side, lift)[2]) /
      0.002;
    const len = Math.hypot(dzdx, dzdy, 1);
    return [(-side * dzdx) / len, (-side * dzdy) / len, side / len];
  };
  function add(a, b, c, level) {
    const ab = a.distanceToSquared(b),
      bc = b.distanceToSquared(c),
      ca = c.distanceToSquared(a);
    if (level < 4 && Math.max(ab, bc, ca) > 0.012) {
      let endA = a,
        endB = b,
        other = c;
      if (bc >= ab && bc >= ca) {
        endA = b;
        endB = c;
        other = a;
      } else if (ca >= ab) {
        endA = c;
        endB = a;
        other = b;
      }
      const mid = new THREE.Vector2().addVectors(endA, endB).multiplyScalar(0.5);
      add(endA, mid, other, level + 1);
      add(mid, endB, other, level + 1);
      return;
    }
    const winding = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (const v of winding * side > 0 ? [a, b, c] : [a, c, b]) {
      vertices.push(...surfacePoint(s, v.x, v.y, side, lift));
      normals.push(...normal(v.x, v.y));
    }
  }
  indices.forEach(([a, b, c]) => add(contour[a], contour[b], contour[c], 0));
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return mesh(s.root, geom, color, surface);
}
function button(s, x, y, col, radius = 0.014, side = 1, lift = 0.018) {
  const pt = surfacePoint(s, x, y, side, lift);
  return oval(
    s.root,
    col,
    pt,
    [radius, radius, radius * 0.46],
    [0, side * x * 0.95, 0],
    'metal',
    true,
  );
}
function buttons(s, x, levels, col, r = 0.015) {
  for (const y of levels) button(s, x, y, col, r);
}
function mirrored(s, shape, color, options) {
  for (const sign of [-1, 1])
    inset(
      s,
      shape.map(([x, y]) => [x * sign, y]),
      color,
      options,
    );
}
function pocket(s, x, y, w, h, col, flap = false, baseLift = 0) {
  const left = x - w / 2,
    right = x + w / 2,
    top = y + h / 2,
    bottom = y - h / 2;
  const points = [
    [left, top],
    [right, top],
    [right, bottom + 0.026],
    [x, bottom],
    [left, bottom + 0.026],
  ];
  inset(s, points, col, { lift: baseLift + 0.016 });
  seam(
    s,
    [points[0], points[4], points[3], points[2], points[1]],
    pale(col, 0.22),
    0.004,
    1,
    baseLift + 0.022,
  );
  if (flap) {
    inset(
      s,
      [
        [left - 0.005, top + 0.014],
        [right + 0.005, top + 0.014],
        [right, top - 0.035],
        [x, top - 0.063],
        [left, top - 0.035],
      ],
      pale(col, 0.075),
      { lift: baseLift + 0.029 },
    );
    button(s, x, top - 0.029, brass, 0.009, 1, baseLift + 0.037);
  }
}
function pointedCollar(s, col) {
  mirrored(
    s,
    [
      [0.022, 0.786],
      [0.162, 0.849],
      [0.253, 0.799],
      [0.205, 0.652],
      [0.115, 0.73],
    ],
    col,
    { lift: 0.022 },
  );
}
function collarRing(s, col, tall = 0.91, open = 0) {
  const rows = [
    [0.793, 0.26, 0.165],
    [0.817, 0.219, 0.159],
    [0.837, 0.195, 0.15],
    [tall - 0.014, 0.192, 0.149],
    [tall, 0.182, 0.139],
    [tall - 0.002, 0.151, 0.117],
  ];
  profile(s.root, rows, col, { segments: 30, gap: open ? rows.map(() => open) : null });
}
function zipper(s, pts) {
  seam(s, pts, dark(s.color, 0.74), 0.012, 1, 0.012);
  seam(s, pts, silver, 0.004, 1, 0.022);
  const [x, y] = pts[pts.length - 1],
    p = surfacePoint(s, x, y - 0.031, 1, 0.027);
  patch(s.root, silver, p, [0.02, 0.052, 0.011], 0.005, [0, 0, -0.2], 'metal');
}
function star(s, x, y, r, col, side = 1, lift = 0.023) {
  const outline = [];
  for (let n = 0; n < 10; n++) {
    const a = PI / 2 + (n * TAU) / 10,
      rad = n % 2 ? r * 0.43 : r;
    outline.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad]);
  }
  inset(s, outline, col, { side, lift });
}
function diamond(s, x, y, w, h, col, side = 1, lift = 0.018) {
  return inset(
    s,
    [
      [x, y + h],
      [x + w, y],
      [x, y - h],
      [x - w, y],
    ],
    col,
    { side, lift },
  );
}
function flash(s, x, y, size, col, side = 1) {
  const coords = [
    [-0.12, 0.53],
    [0.45, 0.53],
    [0.05, 0.09],
    [0.37, 0.09],
    [-0.37, -0.56],
    [-0.14, -0.07],
    [-0.46, -0.07],
  ];
  inset(
    s,
    coords.map(([u, v]) => [x + u * size, y + v * size]),
    col,
    { side, lift: 0.024 },
  );
}
function bow(s, col, y = 0.721) {
  for (const side of [-1, 1]) {
    const pts = [
      [0.007, y + 0.003],
      [0.123, y + 0.084],
      [0.169, y + 0.067],
      [0.158, y - 0.002],
      [0.125, y - 0.054],
    ].map(([x, h]) => [side * x, h]);
    inset(s, pts, col, { lift: 0.04 });
    seam(
      s,
      [
        [side * 0.02, y + 0.004],
        [side * 0.083, y + 0.025],
        [side * 0.128, y + 0.029],
      ],
      pale(col, 0.23),
      0.006,
      1,
      0.051,
    );
  }
  oval(
    s.root,
    dark(col, 0.22),
    surfacePoint(s, 0, y, 1, 0.044),
    [0.034, 0.031, 0.021],
    null,
    'soft',
    true,
  );
}
function waistBelt(s, low, high, col, metal = brass) {
  stripe(s, low, high, col, 0.015);
  const y = (low + high) / 2,
    p = surfacePoint(s, 0, y, 1, 0.024);
  patch(s.root, metal, p, [0.111, high - low + 0.015, 0.016], 0.012, null, 'metal');
  patch(s.root, col, [p[0], p[1], p[2] + 0.013], [0.073, (high - low) * 0.64, 0.008], 0.006);
}
function varsity(root, col) {
  const s = cloth(root, jacket, col, 0.85),
    trim = dark(col, 0.6);
  stripe(s, -0.024, 0.07, trim, 0.009);
  stripe(s, 0.004, 0.018, ivory, 0.013);
  stripe(s, 0.038, 0.051, ivory, 0.013);
  collarRing(s, trim, 0.883, 0.31);
  seam(
    s,
    [
      [0, 0.036],
      [0, 0.27],
      [0, 0.53],
      [0, 0.72],
      [0, 0.806],
    ],
    dark(col, 0.42),
    0.021,
  );
  for (const y of [0.108, 0.248, 0.388, 0.529, 0.666, 0.761])
    button(s, 0, y, ivory, 0.014, 1, 0.035);
  const patchShape = [
    [-0.285, 0.597],
    [-0.231, 0.597],
    [-0.191, 0.507],
    [-0.16, 0.597],
    [-0.107, 0.597],
    [-0.173, 0.421],
    [-0.209, 0.421],
  ];
  inset(s, patchShape, ivory, { lift: 0.023 });
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.204, 0.159],
        [sign * 0.245, 0.205],
        [sign * 0.281, 0.243],
      ],
      ivory,
      0.015,
    );
  inset(
    s,
    [
      [-0.145, 0.52],
      [-0.102, 0.571],
      [0.067, 0.571],
      [0.126, 0.53],
      [0.126, 0.48],
      [0.073, 0.434],
      [-0.061, 0.403],
      [-0.067, 0.371],
      [0.14, 0.371],
      [0.14, 0.314],
      [-0.136, 0.314],
      [-0.136, 0.422],
      [-0.092, 0.459],
      [0.05, 0.489],
      [0.055, 0.523],
      [0.028, 0.54],
      [-0.081, 0.54],
      [-0.105, 0.508],
    ],
    ivory,
    { side: -1, lift: 0.016 },
  );
  star(s, -0.2, 0.648, 0.038, ivory, -1);
}
function denim(root, col) {
  const s = cloth(root, jacket, col, 0.86),
    thread = '#e0c296';
  pointedCollar(s, pale(col, 0.12));
  stripe(s, -0.032, 0.047, dark(col, 0.14));
  seam(
    s,
    [
      [-0.025, 0.009],
      [-0.025, 0.29],
      [-0.025, 0.58],
      [-0.025, 0.79],
    ],
    thread,
    0.0045,
  );
  buttons(s, 0.006, [0.05, 0.2, 0.35, 0.5, 0.65, 0.76], brass, 0.013);
  for (const sign of [-1, 1]) {
    pocket(s, sign * 0.206, 0.528, 0.153, 0.162, dark(col, 0.17), true);
    seam(
      s,
      [
        [sign * 0.159, 0.041],
        [sign * 0.145, 0.188],
        [sign * 0.154, 0.37],
        [sign * 0.184, 0.43],
      ],
      thread,
      0.0045,
    );
    seam(
      s,
      [
        [sign * 0.288, 0.091],
        [sign * 0.26, 0.165],
        [sign * 0.237, 0.223],
      ],
      dark(col, 0.5),
      0.01,
    );
    seam(
      s,
      [
        [sign * 0.298, 0.634],
        [sign * 0.153, 0.615],
        [sign * 0.033, 0.617],
      ],
      thread,
      0.006,
    );
  }
  inset(
    s,
    [
      [-0.304, 0.716],
      [0.304, 0.716],
      [0.326, 0.602],
      [0, 0.537],
      [-0.326, 0.602],
    ],
    dark(col, 0.16),
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.312, 0.606],
      [0, 0.547],
      [0.312, 0.606],
    ],
    thread,
    0.006,
    -1,
    0.019,
  );
}
function breton(root, col) {
  const s = cloth(root, shirt, ivory, 0.9);
  for (let i = 0; i < 5; i++) {
    const y = 0.055 + i * 0.118;
    stripe(s, y, y + 0.053, col, 0.005);
  }
  stripe(s, 0.675, 0.699, col, 0.005);
  collarRing(s, col, 0.851, 0.09);
  const points = [
    [0.152, 0.662],
    [0.275, 0.661],
    [0.272, 0.546],
    [0.214, 0.516],
    [0.154, 0.548],
  ];
  inset(s, points, col, { lift: 0.012 });
  seam(
    s,
    [
      [0.162, 0.643],
      [0.263, 0.643],
    ],
    ivory,
    0.004,
    1,
    0.019,
  );
}
function blazer(root, col) {
  const s = cloth(root, jacket, col, 0.84);
  inset(
    s,
    [
      [-0.178, 0.825],
      [0.176, 0.825],
      [0.111, 0.58],
      [0.027, 0.396],
      [-0.061, 0.502],
    ],
    '#f1e9da',
    { lift: 0.014 },
  );
  inset(
    s,
    [
      [-0.032, 0.779],
      [0.033, 0.779],
      [0.019, 0.721],
      [0.046, 0.544],
      [0.016, 0.492],
      [-0.027, 0.532],
      [-0.008, 0.721],
    ],
    '#765066',
    { lift: 0.023 },
  );
  mirrored(
    s,
    [
      [0.148, 0.842],
      [0.251, 0.803],
      [0.3, 0.731],
      [0.192, 0.702],
      [0.232, 0.649],
      [0.034, 0.403],
      [0.122, 0.68],
    ],
    pale(col, 0.105),
    { lift: 0.032 },
  );
  seam(
    s,
    [
      [-0.018, 0.406],
      [-0.027, 0.32],
      [-0.029, 0.175],
      [-0.113, -0.013],
    ],
    dark(col, 0.38),
    0.0065,
  );
  buttons(s, -0.032, [0.367, 0.216], brass, 0.019);
  for (const sign of [-1, 1]) {
    inset(
      s,
      [
        [0.142, 0.242],
        [0.301, 0.244],
        [0.294, 0.205],
        [0.147, 0.204],
      ].map(([x, y]) => [sign * x, y]),
      pale(col, 0.07),
      { lift: 0.017 },
    );
  }
  inset(
    s,
    [
      [0.153, 0.584],
      [0.186, 0.627],
      [0.205, 0.607],
      [0.237, 0.641],
      [0.258, 0.587],
    ],
    ivory,
    { lift: 0.018 },
  );
  seam(
    s,
    [
      [0.139, 0.575],
      [0.2, 0.581],
      [0.271, 0.59],
    ],
    dark(col, 0.56),
    0.011,
    1,
    0.021,
  );
  seam(
    s,
    [
      [0, -0.026],
      [0, 0.155],
      [0, 0.356],
      [0, 0.594],
      [0, 0.778],
    ],
    dark(col, 0.25),
    0.0045,
    -1,
  );
}
function overalls(root, col) {
  const s = cloth(root, shirt, '#e8d4b7');
  stripe(s, -0.017, 0.217, col, 0.011);
  const bib = [
    [-0.266, 0.164],
    [-0.269, 0.522],
    [-0.211, 0.607],
    [-0.181, 0.738],
    [0.181, 0.738],
    [0.211, 0.607],
    [0.269, 0.522],
    [0.266, 0.164],
  ];
  inset(s, bib, col, { lift: 0.026 });
  mirrored(
    s,
    [
      [0.093, 0.719],
      [0.158, 0.841],
      [0.229, 0.82],
      [0.184, 0.677],
    ],
    dark(col, 0.1),
    { lift: 0.033 },
  );
  pocket(s, 0, 0.541, 0.245, 0.163, dark(col, 0.19), false, 0.025);
  seam(
    s,
    [
      [-0.118, 0.603],
      [0, 0.609],
      [0.118, 0.603],
    ],
    pale(col, 0.25),
    0.006,
    1,
    0.051,
  );
  for (const sign of [-1, 1]) {
    button(s, sign * 0.143, 0.713, brass, 0.022, 1, 0.042);
    seam(
      s,
      [
        [sign * 0.257, 0.193],
        [sign * 0.253, 0.398],
        [sign * 0.257, 0.513],
        [sign * 0.204, 0.605],
      ],
      pale(col, 0.27),
      0.005,
      1,
      0.034,
    );
    inset(
      s,
      [
        [sign * 0.126, 0.838],
        [sign * 0.209, 0.812],
        [-sign * 0.077, 0.211],
        [-sign * 0.162, 0.202],
      ],
      col,
      { side: -1, lift: 0.015 + (sign > 0 ? 0.009 : 0) },
    );
  }
  button(s, 0, 0.457, brass, 0.014, -1, 0.038);
}
function wrap(root, col) {
  const s = cloth(root, elongated, col, 0.94);
  inset(
    s,
    [
      [-0.17, 0.836],
      [-0.105, 0.846],
      [0.289, 0.38],
      [0.251, 0.314],
    ],
    ivory,
    { lift: 0.018 },
  );
  inset(
    s,
    [
      [0.171, 0.842],
      [0.107, 0.832],
      [-0.224, 0.399],
      [-0.184, 0.312],
    ],
    pale(col, 0.35),
    { lift: 0.026 },
  );
  stripe(s, 0.198, 0.333, tint(col, '#4a304c', 0.76), 0.017);
  stripe(s, 0.246, 0.273, '#e2bd82', 0.022);
  diamond(s, 0.151, 0.257, 0.034, 0.027, brass, 1, 0.037);
  for (const sign of [-1, 1]) {
    const x = sign * 0.22;
    for (let i = 0; i < 3; i++) {
      const xx = x + sign * (i % 2) * 0.038,
        y = -0.086 + i * 0.064;
      seam(
        s,
        [
          [xx - 0.026, y],
          [xx, y + 0.023],
          [xx + 0.026, y],
        ],
        ivory,
        0.006,
        sign,
        0.017,
      );
    }
  }
  const y = 0.275,
    z = surfacePoint(s, 0, y, -1, 0.047)[2];
  for (const sign of [-1, 1])
    oval(
      root,
      pale(col, 0.22),
      [sign * 0.082, y, z],
      [0.102, 0.066, 0.035],
      [0, 0.12 * sign, 0.27 * sign],
    );
  oval(root, brass, [0, y, z - 0.025], [0.035, 0.038, 0.025], null, 'soft', true);
}
function poncho(root, col) {
  cloth(root, tight, '#584a55');
  const drape = [
    [0, 0.581, 0.292],
    [0.055, 0.574, 0.29],
    [0.42, 0.516, 0.27],
    [0.71, 0.415, 0.234],
    [0.88, 0.327, 0.188],
    [1, 0.182, 0.139],
  ];
  const point = (u, t, lift = 0) => {
    const a = TAU * u,
      cs = Math.cos(a),
      sn = Math.sin(a),
      [, rx, rz] = section(drape, t);
    const edge = 0.269 - 0.231 * Math.pow(Math.abs(cs), 1.5);
    const fold = Math.cos(10 * a) * 0.012 * (1 - t);
    return [(rx + fold + lift) * sn, edge + (0.861 - edge) * t, (rz + fold * 0.63 + lift) * cs];
  };
  mesh(
    root,
    geometryGrid(64, 14, (u, t) => point(u, t)),
    col,
  );
  const band = (t, h, c, zig = 0) =>
    mesh(
      root,
      geometryGrid(80, 2, (u, v) =>
        point(u, t + h * v + zig * (1 - Math.abs(((u * 12) % 1) * 2 - 1)), 0.007),
      ),
      c,
    );
  band(0.033, 0.027, ivory);
  band(0.109, 0.075, '#684d58', 0.038);
  band(0.224, 0.017, ivory, 0.024);
  band(0.723, 0.026, pale(col, 0.35));
  band(0.772, 0.031, '#74545f');
  for (let i = 0; i < 23; i++) {
    const p = point((i + 0.5) / 23, 0),
      a = (TAU * (i + 0.5)) / 23;
    cord(
      root,
      [
        p,
        [p[0] + 0.007 * Math.sin(a), p[1] - 0.037, p[2] + 0.003 * Math.cos(a)],
        [p[0] + 0.013 * Math.sin(a), p[1] - 0.061, p[2] + 0.01 * Math.cos(a)],
      ],
      [0.009, 0.009, 0.004],
      i % 2 ? ivory : pale(col, 0.22),
      { sides: 5, steps: 5 },
    );
  }
  profile(
    root,
    [
      [0.818, 0.214, 0.166],
      [0.852, 0.207, 0.16],
      [0.884, 0.181, 0.14],
      [0.887, 0.154, 0.119],
    ],
    '#66505a',
  );
}
function track(root, col) {
  const s = cloth(root, uniform, col, 0.91);
  stripe(s, -0.027, 0.056, dark(col, 0.55), 0.009);
  collarRing(s, dark(col, 0.32), 0.92, 0.065);
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.338, 0.692],
        [-0.318, 0.617],
        [0, 0.463],
        [0.318, 0.617],
        [0.338, 0.692],
        [0, 0.535],
      ],
      ivory,
      { side },
    );
    inset(
      s,
      [
        [-0.303, 0.606],
        [-0.291, 0.577],
        [0, 0.432],
        [0.291, 0.577],
        [0.303, 0.606],
        [0, 0.466],
      ],
      dark(col, 0.48),
      { side, lift: 0.016 },
    );
  }
  zipper(s, [
    [0, 0.004],
    [0, 0.227],
    [0, 0.451],
    [0, 0.652],
    [0, 0.803],
  ]);
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.18, 0.096],
        [sign * 0.213, 0.172],
        [sign * 0.262, 0.252],
      ],
      dark(col, 0.6),
      0.01,
    );
}
function knight(root, col) {
  const s = cloth(root, tight, '#4b454b', 0.88);
  const plate = cloth(
    root,
    [
      [0.186, 0.321, 0.211],
      [0.22, 0.351, 0.23],
      [0.305, 0.373, 0.251],
      [0.456, 0.399, 0.268],
      [0.603, 0.405, 0.263],
      [0.702, 0.369, 0.226],
      [0.781, 0.283, 0.187],
      [0.836, 0.193, 0.144],
    ],
    col,
    0.76,
    'metal',
  );
  stripe(plate, 0.214, 0.243, dark(col, 0.42));
  stripe(plate, 0.246, 0.259, brass);
  collarRing(plate, dark(col, 0.28), 0.887);
  const edge = [
    [-0.323, 0.628],
    [0, 0.496],
    [0.323, 0.628],
  ];
  seam(plate, edge, pale(col, 0.45), 0.01, 1, 0.016);
  inset(
    plate,
    [
      [0, 0.715],
      [-0.151, 0.62],
      [-0.119, 0.49],
      [0, 0.369],
      [0.119, 0.49],
      [0.151, 0.62],
    ],
    dark(col, 0.22),
    { lift: 0.026, surface: 'metal' },
  );
  diamond(plate, 0, 0.554, 0.069, 0.126, brass, 1, 0.039);
  for (const side of [-1, 1]) {
    inset(
      plate,
      [
        [side * 0.016, 0.797],
        [side * 0.083, 0.794],
        [side * 0.273, 0.586],
        [side * 0.273, 0.539],
      ],
      '#716056',
      { side: -1, lift: 0.017 },
    );
  }
  for (const [low, high, wide] of [
    [-0.076, 0.018, 0.374],
    [0.003, 0.096, 0.361],
    [0.081, 0.171, 0.345],
  ]) {
    profile(
      root,
      [
        [low, 0.92 * wide, 0.207],
        [low + 0.014, wide, 0.234],
        [high - 0.011, wide * 0.983, 0.227],
        [high, wide * 0.95, 0.216],
      ],
      dark(col, 0.26),
      { power: 0.82, surface: 'metal' },
    );
    profile(
      root,
      [
        [low + 0.016, wide + 0.002, 0.236],
        [low + 0.028, wide, 0.235],
      ],
      pale(col, 0.22),
      { power: 0.82 },
    );
  }
  waistBelt(s, 0.144, 0.206, '#715748');
}
function spacesuit(root, col) {
  const s = cloth(root, jacket, col, 0.87);
  stripe(s, 0.028, 0.112, '#606572', 0.013);
  stripe(s, 0.049, 0.07, '#c18f5b', 0.019);
  collarRing(s, '#5a5c6b', 0.9);
  profile(
    root,
    [
      [0.867, 0.199, 0.16],
      [0.882, 0.2, 0.162],
      [0.899, 0.194, 0.156],
    ],
    '#e7a65d',
  );
  const panelPos = surfacePoint(s, 0, 0.543, 1, 0.024);
  patch(root, '#505765', panelPos, [0.29, 0.208, 0.05], 0.038);
  patch(
    root,
    '#a7b9b4',
    [0, panelPos[1] + 0.025, panelPos[2] + 0.035],
    [0.224, 0.105, 0.025],
    0.018,
  );
  patch(
    root,
    '#556a70',
    [-0.04, panelPos[1] + 0.031, panelPos[2] + 0.051],
    [0.096, 0.062, 0.006],
    0.009,
  );
  for (let i = 0; i < 3; i++) {
    const x = -0.068 + i * 0.068;
    oval(
      root,
      ['#d78558', '#e6bc72', '#a1c5ba'][i],
      [x, 0.481, panelPos[2] + 0.035],
      [0.018, 0.018, 0.01],
      null,
      'soft',
      true,
    );
  }
  for (const sign of [-1, 1]) {
    const p = surfacePoint(s, sign * 0.188, 0.293, 1, 0.021);
    oval(root, '#666979', p, [0.047, 0.05, 0.025], null, 'metal', true);
    cord(
      root,
      [
        [p[0], p[1], p[2] + 0.02],
        [sign * 0.238, 0.207, 0.246],
        [sign * 0.326, 0.158, 0.2],
        [sign * 0.378, 0.184, 0.121],
        [sign * 0.383, 0.233, 0.082],
      ],
      0.017,
      '#b09b80',
      { steps: 12, sides: 8 },
    );
  }
  patch(root, '#6f7480', [0, 0.449, -0.24], [0.374, 0.472, 0.115], 0.05);
  patch(root, pale(col, 0.1), [0, 0.454, -0.311], [0.329, 0.404, 0.057], 0.042);
  for (const sign of [-1, 1])
    patch(root, '#dc9655', [sign * 0.107, 0.451, -0.346], [0.03, 0.337, 0.011], 0.009);
}
function sailor(root, col) {
  const s = cloth(root, blouse, col, 0.91);
  const neck = '#374d71',
    tie = '#c86b63';
  stripe(s, 0.021, 0.075, neck, 0.007);
  inset(
    s,
    [
      [-0.292, 0.793],
      [-0.161, 0.842],
      [0, 0.731],
      [0.161, 0.842],
      [0.292, 0.793],
      [0.226, 0.697],
      [0, 0.487],
      [-0.226, 0.697],
    ],
    neck,
  );
  seam(
    s,
    [
      [-0.263, 0.764],
      [-0.214, 0.698],
      [0, 0.516],
      [0.214, 0.698],
      [0.263, 0.764],
    ],
    ivory,
    0.008,
    1,
    0.024,
  );
  inset(
    s,
    [
      [-0.288, 0.789],
      [0.288, 0.789],
      [0.293, 0.55],
      [-0.293, 0.55],
    ],
    neck,
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.265, 0.746],
      [-0.265, 0.577],
      [0, 0.571],
      [0.265, 0.577],
      [0.265, 0.746],
    ],
    ivory,
    0.008,
    -1,
    0.022,
  );
  const y = 0.536;
  inset(
    s,
    [
      [0, y + 0.006],
      [-0.09, 0.375],
      [-0.06, 0.309],
      [0.021, 0.432],
      [0.074, 0.339],
      [0.096, 0.387],
      [0.027, y + 0.013],
    ],
    tie,
    { lift: 0.033 },
  );
  oval(
    root,
    dark(tie, 0.11),
    surfacePoint(s, 0, y, 1, 0.034),
    [0.047, 0.035, 0.019],
    null,
    'soft',
    true,
  );
}
function cableknit(root, col) {
  const s = cloth(root, blouse, col, 0.95);
  stripe(s, 0.003, 0.085, dark(col, 0.22), 0.01);
  collarRing(s, pale(col, 0.055), 0.923);
  for (const side of [-1, 1]) {
    for (const x of [-0.18, 0, 0.18]) {
      for (const sign of [-1, 1]) {
        const pts = [];
        for (let j = 0; j <= 17; j++) {
          const y = 0.121 + j * 0.036,
            dx = 0.034 * Math.sin((j / 17) * PI * 5) * sign;
          pts.push([x + dx, y]);
        }
        seam(
          s,
          pts,
          sign > 0 ? pale(col, 0.14) : dark(col, 0.15),
          0.012,
          side,
          0.014 + (sign > 0 ? 0.003 : 0),
        );
      }
    }
  }
}
function crop(root, col) {
  const undershirt = cloth(root, tight, ivory, 0.92);
  stripe(undershirt, 0.043, 0.054, '#d7c8b3', 0.003);
  const s = cloth(
    root,
    [
      [0.21, 0.383, 0.229],
      [0.223, 0.398, 0.238],
      [0.31, 0.391, 0.239],
      [0.559, 0.396, 0.237],
      [0.676, 0.386, 0.224],
      [0.753, 0.355, 0.208],
      [0.821, 0.264, 0.166],
      [0.852, 0.172, 0.132],
    ],
    col,
    0.91,
  );
  stripe(s, 0.226, 0.249, dark(col, 0.21), 0.007);
  collarRing(s, dark(col, 0.45), 0.865);
  for (const side of [-1, 1]) {
    mirrored(
      s,
      [
        [0.141, 0.839],
        [0.258, 0.813],
        [0.348, 0.747],
        [0.368, 0.686],
        [0.346, 0.55],
        [0.276, 0.663],
      ],
      ivory,
      { side },
    );
  }
  star(s, 0, 0.531, 0.1, ivory);
  star(s, 0, 0.531, 0.054, pale(col, 0.025), 1, 0.027);
  star(s, 0, 0.667, 0.052, ivory, -1);
}
function moto(root, col) {
  const s = cloth(root, jacket, col, 0.84);
  waistBelt(s, -0.011, 0.061, dark(col, 0.51), silver);
  inset(
    s,
    [
      [-0.186, 0.835],
      [-0.066, 0.824],
      [0.216, 0.597],
      [0.166, 0.518],
      [-0.024, 0.59],
    ],
    pale(col, 0.12),
    { lift: 0.022 },
  );
  inset(
    s,
    [
      [0.169, 0.836],
      [0.276, 0.769],
      [0.225, 0.703],
      [0.305, 0.672],
      [0.126, 0.491],
      [0.115, 0.67],
    ],
    pale(col, 0.18),
    { lift: 0.028 },
  );
  zipper(s, [
    [-0.212, 0.052],
    [-0.119, 0.199],
    [-0.018, 0.369],
    [0.091, 0.541],
    [0.124, 0.698],
    [0.132, 0.801],
  ]);
  for (const sign of [-1, 1]) {
    button(s, sign * 0.215, 0.713, silver, 0.015, 1, 0.045);
    const pts = [
      [sign * 0.185, 0.163],
      [sign * 0.236, 0.235],
      [sign * 0.277, 0.289],
    ];
    seam(s, pts, '#23222a', 0.014);
    seam(s, pts, silver, 0.005, 1, 0.022);
  }
  inset(
    s,
    [
      [-0.315, 0.712],
      [0, 0.624],
      [0.315, 0.712],
      [0.312, 0.628],
      [0, 0.537],
      [-0.312, 0.628],
    ],
    dark(col, 0.34),
    { side: -1 },
  );
  for (const y of [0.617, 0.583])
    seam(
      s,
      [
        [-0.26, y + 0.053],
        [0, y - 0.017],
        [0.26, y + 0.053],
      ],
      pale(col, 0.17),
      0.006,
      -1,
      0.022,
    );
}
function slicker(root, col) {
  const s = cloth(root, longCoat, col, 0.92);
  oval(root, dark(col, 0.15), [0, 0.794, -0.158], [0.317, 0.204, 0.175], [0.27, 0, 0]);
  collarRing(s, dark(col, 0.3), 0.889, 0.42);
  inset(
    s,
    [
      [-0.053, -0.111],
      [0.048, -0.111],
      [0.046, 0.755],
      [-0.047, 0.779],
    ],
    pale(col, 0.095),
    { lift: 0.018 },
  );
  buttons(s, 0.007, [-0.034, 0.145, 0.335, 0.525, 0.697], '#756451', 0.015);
  for (const sign of [-1, 1]) pocket(s, sign * 0.232, 0.154, 0.157, 0.179, dark(col, 0.11), true);
  stripe(s, -0.119, -0.104, '#e9d9aa', 0.007);
  inset(
    s,
    [
      [-0.314, 0.709],
      [0.314, 0.709],
      [0.321, 0.589],
      [0, 0.527],
      [-0.321, 0.589],
    ],
    pale(col, 0.09),
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.311, 0.594],
      [0, 0.532],
      [0.311, 0.594],
    ],
    dark(col, 0.28),
    0.006,
    -1,
    0.021,
  );
}
function folk(root, col) {
  const s = cloth(root, elongated, col, 0.92);
  const thread = '#f3c289',
    leaves = '#9bb89d';
  stripe(s, -0.146, -0.114, '#784854');
  stripe(s, -0.107, -0.085, thread);
  inset(
    s,
    [
      [-0.188, 0.816],
      [-0.136, 0.84],
      [0, 0.713],
      [0.136, 0.84],
      [0.188, 0.816],
      [0, 0.573],
    ],
    dark(col, 0.4),
  );
  seam(
    s,
    [
      [-0.17, 0.809],
      [0, 0.606],
      [0.17, 0.809],
    ],
    thread,
    0.011,
    1,
    0.022,
  );
  for (const side of [-1, 1]) {
    for (const sign of [-1, 1]) {
      const x = sign * 0.17;
      seam(
        s,
        [
          [x - 0.026, 0.161],
          [x + 0.018, 0.244],
          [x - 0.018, 0.337],
          [x + 0.013, 0.411],
        ],
        leaves,
        0.006,
        side,
      );
      for (let j = 0; j < 3; j++) {
        const y = 0.207 + j * 0.069,
          offset = sign * (j % 2 ? -0.024 : 0.027);
        diamond(s, x + offset, y, 0.02, 0.012, j === 1 ? leaves : thread, side, 0.017);
      }
    }
  }
  diamond(s, 0, 0.403, 0.027, 0.041, thread);
}
function turtleneck(root, col) {
  const s = cloth(root, tight, col, 0.96);
  stripe(s, 0.018, 0.096, dark(col, 0.12), 0.006);
  collarRing(s, pale(col, 0.04), 0.961);
  for (const y of [0.897, 0.923, 0.946])
    profile(
      root,
      [
        [y, 0.196, 0.151],
        [y + 0.006, 0.195, 0.151],
      ],
      dark(col, 0.17),
      { segments: 28 },
    );
  for (const side of [-1, 1])
    for (const x of [-0.252, -0.186, -0.118, -0.051, 0.018, 0.086, 0.154, 0.22]) {
      const pts = [
        [x * 0.92, 0.11],
        [x, 0.298],
        [x * 1.04, 0.53],
        [x, 0.696],
        [x * 0.77, 0.781],
      ];
      seam(s, pts, pale(col, 0.059), 0.0045, side, 0.007);
    }
}
function jerseyTop(root, col) {
  const s = cloth(root, jersey, col, 0.86),
    gold = '#eac178';
  stripe(s, -0.011, 0.014, ivory, 0.006);
  mirrored(
    s,
    [
      [0.274, 0.168],
      [0.337, 0.104],
      [0.35, 0.408],
      [0.32, 0.574],
      [0.281, 0.608],
      [0.297, 0.436],
    ],
    dark(col, 0.42),
  );
  for (const side of [-1, 1]) {
    const band = [
      [-0.188, 0.809],
      [-0.112, 0.769],
      [0, 0.733],
      [0.112, 0.769],
      [0.188, 0.809],
    ];
    seam(s, band, ivory, 0.016, side, 0.012);
    const two = [
      [-0.161, 0.505],
      [-0.126, 0.566],
      [-0.032, 0.565],
      [0.001, 0.526],
      [-0.001, 0.469],
      [-0.048, 0.429],
      [-0.117, 0.394],
      [-0.118, 0.368],
      [0.004, 0.368],
      [0.004, 0.322],
      [-0.164, 0.322],
      [-0.164, 0.419],
      [-0.105, 0.454],
      [-0.046, 0.481],
      [-0.045, 0.513],
      [-0.069, 0.528],
      [-0.11, 0.526],
      [-0.123, 0.492],
    ];
    const three = [
      [0.033, 0.559],
      [0.134, 0.561],
      [0.169, 0.523],
      [0.165, 0.469],
      [0.141, 0.441],
      [0.167, 0.412],
      [0.166, 0.362],
      [0.136, 0.329],
      [0.027, 0.329],
      [0.028, 0.373],
      [0.109, 0.373],
      [0.122, 0.391],
      [0.116, 0.413],
      [0.067, 0.417],
      [0.069, 0.462],
      [0.112, 0.466],
      [0.124, 0.487],
      [0.12, 0.51],
      [0.034, 0.511],
    ];
    inset(s, two, gold, { side, lift: 0.016 });
    inset(s, three, ivory, { side, lift: 0.016 });
  }
  seam(
    s,
    [
      [-0.128, 0.626],
      [0, 0.641],
      [0.127, 0.625],
    ],
    ivory,
    0.01,
  );
}
function blouseTop(root, col) {
  const s = cloth(root, blouse, col, 0.96);
  collarRing(s, pale(col, 0.18), 0.885, 0.16);
  stripe(s, 0.022, 0.102, dark(col, 0.2), 0.009);
  bow(s, '#78576d', 0.731);
  for (const sign of [-1, 1]) {
    inset(
      s,
      [
        [sign * 0.012, 0.723],
        [sign * 0.043, 0.708],
        [sign * 0.083, 0.542],
        [sign * 0.04, 0.557],
      ],
      '#78576d',
      { lift: 0.024 },
    );
  }
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.104 + (j % 2) * 0.041,
          y = 0.191 + j * 0.111;
        if (side === 1 && Math.abs(x) < 0.073 && y > 0.47) continue;
        oval(
          root,
          pale(col, 0.5),
          surfacePoint(s, x, y, side, 0.005),
          [0.014, 0.013, 0.005],
          [0, x * side * 1.17, 0],
          'soft',
          true,
        );
      }
    }
  }
}
function ranger(root, col) {
  const s = cloth(root, uniform, col);
  pointedCollar(s, dark(col, 0.18));
  for (const sign of [-1, 1]) pocket(s, sign * 0.204, 0.478, 0.155, 0.151, pale(col, 0.055), true);
  const scarf = '#bd7a4b';
  collarRing(s, scarf, 0.903, 0.19);
  const tie = [
    [-0.149, 0.808],
    [0.098, 0.818],
    [0.132, 0.729],
    [0.029, 0.591],
    [-0.117, 0.715],
  ];
  inset(s, tie, scarf, { lift: 0.022 });
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.27, 0.765],
        [-0.191, 0.801],
        [0.289, 0.145],
        [0.239, 0.067],
      ],
      '#765945',
      { side, lift: 0.03 },
    );
    seam(
      s,
      [
        [-0.241, 0.757],
        [-0.096, 0.564],
        [0.084, 0.326],
        [0.256, 0.103],
      ],
      '#c29868',
      0.005,
      side,
      0.034,
    );
  }
  const bag = group(root, 0.292, 0.126, 0.151);
  bag.rotation.y = 0.62;
  bag.rotation.z = -0.083;
  patch(bag, '#765947', [0, 0, 0], [0.166, 0.159, 0.044], 0.027);
  patch(bag, '#a48159', [0, 0.035, 0.027], [0.172, 0.091, 0.025], 0.018);
  oval(bag, brass, [0, 0.012, 0.046], [0.012, 0.012, 0.005], null, 'metal', true);
}
function chef(root, col) {
  const s = cloth(root, uniform, col, 0.91);
  collarRing(s, dark(col, 0.14), 0.911, 0.17);
  inset(
    s,
    [
      [-0.202, 0.797],
      [0.125, 0.81],
      [0.171, 0.673],
      [0.165, 0.167],
      [-0.197, 0.161],
    ],
    pale(col, 0.072),
    { lift: 0.013 },
  );
  seam(
    s,
    [
      [0.165, 0.162],
      [0.169, 0.394],
      [0.166, 0.668],
      [0.127, 0.799],
    ],
    dark(col, 0.26),
    0.006,
    1,
    0.022,
  );
  for (const x of [-0.132, 0.115]) buttons(s, x, [0.272, 0.407, 0.543, 0.675], '#52515b', 0.021);
  inset(
    s,
    [
      [-0.116, 0.821],
      [0.167, 0.815],
      [0.097, 0.742],
      [0.047, 0.7],
      [-0.092, 0.767],
    ],
    '#b66561',
    { lift: 0.029 },
  );
  inset(
    s,
    [
      [0.032, 0.727],
      [0.08, 0.738],
      [0.129, 0.649],
      [0.111, 0.611],
    ],
    '#a75553',
    { lift: 0.033 },
  );
  seam(
    s,
    [
      [-0.301, 0.678],
      [-0.186, 0.637],
      [0, 0.626],
      [0.186, 0.637],
      [0.301, 0.678],
    ],
    dark(col, 0.18),
    0.006,
    -1,
  );
}
function bowling(root, col) {
  const s = cloth(root, shirt, col, 0.88);
  for (const sign of [-1, 1]) {
    inset(
      s,
      [
        [sign * 0.108, 0.011],
        [sign * 0.203, 0.009],
        [sign * 0.226, 0.752],
        [sign * 0.158, 0.828],
      ],
      ivory,
      { lift: 0.012 },
    );
    seam(
      s,
      [
        [sign * 0.1, 0.01],
        [sign * 0.112, 0.255],
        [sign * 0.122, 0.544],
        [sign * 0.148, 0.778],
      ],
      dark(col, 0.36),
      0.006,
      1,
      0.016,
    );
  }
  pointedCollar(s, dark(col, 0.3));
  buttons(s, 0, [0.096, 0.239, 0.382, 0.525, 0.663], ivory, 0.012);
  pocket(s, 0.204, 0.551, 0.145, 0.113, pale(col, 0.05));
  const pin = (x, y, lean) => {
    const shape = [
      [-0.03, -0.127],
      [0.031, -0.127],
      [0.055, -0.085],
      [0.047, -0.026],
      [0.018, 0.048],
      [0.027, 0.093],
      [0.017, 0.124],
      [0, 0.139],
      [-0.022, 0.122],
      [-0.025, 0.094],
      [-0.014, 0.052],
      [-0.046, -0.032],
      [-0.051, -0.082],
    ];
    const ca = Math.cos(lean),
      sa = Math.sin(lean);
    inset(
      s,
      shape.map(([u, v]) => [x + u * ca - v * sa, y + u * sa + v * ca]),
      ivory,
      { side: -1, lift: 0.021 },
    );
  };
  pin(-0.069, 0.52, -0.19);
  pin(0.061, 0.54, 0.21);
  oval(
    root,
    dark(col, 0.63),
    surfacePoint(s, 0.074, 0.376, -1, 0.031),
    [0.064, 0.064, 0.013],
    null,
    'gloss',
    true,
  );
}
function mage(root, col) {
  const s = cloth(root, elongated, col, 0.93),
    binding = '#d5b175';
  const hood = group(root, 0, 0.812, -0.035);
  profile(
    hood,
    [
      [-0.113, 0.328, 0.22],
      [-0.056, 0.35, 0.225],
      [0.018, 0.307, 0.205],
      [0.095, 0.238, 0.163],
      [0.143, 0.22, 0.159],
      [0.152, 0.193, 0.137],
    ],
    dark(col, 0.22),
    { gap: [0.5, 0.53, 0.5, 0.5, 0.52, 0.57], segments: 28 },
  );
  inset(
    s,
    [
      [-0.165, 0.821],
      [-0.088, 0.837],
      [0.198, 0.352],
      [0.137, 0.311],
    ],
    dark(col, 0.33),
    { lift: 0.02 },
  );
  seam(
    s,
    [
      [-0.13, 0.817],
      [-0.032, 0.645],
      [0.073, 0.477],
      [0.168, 0.329],
    ],
    binding,
    0.009,
    1,
    0.031,
  );
  waistBelt(s, 0.157, 0.241, tint(col, '#493a56', 0.66));
  stripe(s, -0.145, -0.119, binding, 0.008);
  stripe(s, -0.095, -0.084, dark(col, 0.41));
  const back = [
    [-0.132, 0.653],
    [-0.066, 0.532],
    [0.065, 0.575],
    [0.133, 0.453],
    [0.035, 0.369],
  ];
  seam(s, back, pale(col, 0.48), 0.0055, -1, 0.015);
  back.forEach(([x, y], i) => star(s, x, y, i === 1 ? 0.033 : 0.022, binding, -1, 0.024));
  star(s, -0.189, 0.513, 0.058, binding);
  diamond(s, -0.222, 0.41, 0.017, 0.028, pale(col, 0.61));
}
function western(root, col) {
  const s = cloth(root, shirt, col, 0.9),
    yoke = pale(col, 0.3);
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.316, 0.749],
        [-0.155, 0.813],
        [0.153, 0.813],
        [0.317, 0.749],
        [0.315, 0.621],
        [0.213, 0.65],
        [0.104, 0.56],
        [0, 0.603],
        [-0.107, 0.56],
        [-0.212, 0.65],
        [-0.313, 0.621],
      ],
      yoke,
      { side },
    );
    const outline = [
      [-0.306, 0.625],
      [-0.213, 0.651],
      [-0.106, 0.566],
      [0, 0.605],
      [0.106, 0.566],
      [0.213, 0.651],
      [0.306, 0.625],
    ];
    seam(s, outline, dark(col, 0.41), 0.006, side, 0.024);
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.057,
        edge = 0.618 - 0.055 * Math.sin(Math.abs(i) * 0.8),
        lower = edge - 0.071 - (i % 2 === 0 ? 0.03 : 0);
      inset(
        s,
        [
          [x - 0.009, edge],
          [x + 0.01, edge],
          [x + 0.019, lower],
          [x + 0.004, lower - 0.012],
        ],
        pale(col, 0.2),
        { side, lift: 0.018 },
      );
    }
  }
  pointedCollar(s, dark(col, 0.2));
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.12, 0.814],
        [sign * 0.06, 0.741],
        [0, 0.697],
        [sign * 0.042, 0.563],
      ],
      '#4d4141',
      0.008,
      1,
      0.034,
    );
  oval(
    root,
    '#7cb6a8',
    surfacePoint(s, 0, 0.698, 1, 0.04),
    [0.032, 0.039, 0.011],
    null,
    'metal',
    true,
  );
  buttons(s, 0, [0.074, 0.209, 0.346, 0.468], ivory, 0.012);
}

const topArtists = {
  varsity,
  denim,
  breton,
  blazer,
  overalls,
  wrap,
  poncho,
  track,
  knight,
  spacesuit,
  sailor,
  cableknit,
  crop,
  moto,
  slicker,
  folk,
  turtleneck,
  jersey: jerseyTop,
  blouse: blouseTop,
  ranger,
  chef,
  bowling,
  mage,
  western,
};
export function drawTop(parent, id, color) {
  const artist = topArtists[id];
  if (!artist) return false;
  artist(parent, color);
  return true;
}

const upperSleeve = [
  [-0.427, 0.027, 0.03],
  [-0.408, 0.078, 0.082],
  [-0.372, 0.12, 0.124],
  [-0.316, 0.137, 0.138],
  [-0.193, 0.15, 0.153],
  [-0.052, 0.157, 0.161],
  [0.018, 0.148, 0.15],
  [0.065, 0.114, 0.12],
  [0.094, 0.067, 0.073],
  [0.106, 0.014, 0.016],
];
const lowerSleeve = [
  [-0.339, 0.089, 0.091],
  [-0.319, 0.11, 0.11],
  [-0.242, 0.117, 0.118],
  [-0.138, 0.128, 0.129],
  [-0.054, 0.132, 0.136],
  [0.026, 0.13, 0.131],
  [0.067, 0.085, 0.087],
  [0.081, 0.024, 0.027],
];
const upperSkin = [
  [-0.414, 0.044, 0.046],
  [-0.389, 0.078, 0.082],
  [-0.337, 0.095, 0.103],
  [-0.212, 0.105, 0.109],
  [-0.08, 0.116, 0.122],
  [0.009, 0.118, 0.119],
  [0.057, 0.092, 0.097],
  [0.083, 0.053, 0.058],
  [0.091, 0.012, 0.013],
];
const lowerSkin = [
  [-0.325, 0.075, 0.077],
  [-0.298, 0.086, 0.089],
  [-0.236, 0.086, 0.093],
  [-0.123, 0.098, 0.107],
  [-0.029, 0.1, 0.106],
  [0.027, 0.091, 0.098],
  [0.061, 0.07, 0.074],
  [0.073, 0.023, 0.024],
];

const sleeveRecipes = {
  varsity: (c) => ({ upper: ivory, lower: ivory, cuff: dark(c, 0.6) }),
  denim: (c) => ({ upper: c, cuff: dark(c, 0.23), volume: 0.96 }),
  breton: (c) => ({ upper: ivory, cuff: c, volume: 0.92 }),
  blazer: (c) => ({ upper: c, cuff: c, volume: 0.92 }),
  overalls: () => ({ upper: '#e8d4b7', length: 'short', cuff: '#c89070' }),
  wrap: (c) => ({ upper: c, cuff: pale(c, 0.32), shape: 'bell', volume: 1.03 }),
  poncho: () => ({ upper: '#584a55', cuff: '#70515d', volume: 0.78 }),
  track: (c) => ({ upper: c, cuff: dark(c, 0.53), volume: 0.91 }),
  knight: (c) => ({ upper: '#635e65', cuff: dark(c, 0.3), volume: 0.92 }),
  spacesuit: (c) => ({ upper: c, cuff: '#686a78', volume: 1.13 }),
  sailor: (c) => ({ upper: c, length: 'short', cuff: navy }),
  cableknit: (c) => ({ upper: c, cuff: dark(c, 0.22), volume: 1.03 }),
  crop: (c) => ({ upper: ivory, length: 'short', cuff: dark(c, 0.16), volume: 0.97 }),
  moto: (c) => ({ upper: c, cuff: dark(c, 0.48), volume: 0.96 }),
  slicker: (c) => ({ upper: c, cuff: dark(c, 0.18), volume: 1.02 }),
  folk: (c) => ({ upper: pale(c, 0.13), cuff: dark(c, 0.38), shape: 'gathered' }),
  turtleneck: (c) => ({ upper: c, cuff: dark(c, 0.13), volume: 0.82 }),
  jersey: () => ({ length: 'bare' }),
  blouse: (c) => ({ upper: c, cuff: dark(c, 0.21), shape: 'puff' }),
  ranger: (c) => ({ upper: c, length: 'rolled', cuff: pale(c, 0.18), volume: 0.94 }),
  chef: (c) => ({ upper: c, length: 'rolled', cuff: dark(c, 0.13) }),
  bowling: (c) => ({ upper: c, length: 'short', cuff: ivory, volume: 1.02 }),
  mage: (c) => ({ upper: c, cuff: dark(c, 0.29), shape: 'bell', volume: 1.07 }),
  western: (c) => ({ upper: c, cuff: pale(c, 0.24), volume: 0.95 }),
};
function armShape(root, rows, color, power = 0.98) {
  profile(root, rows, color, { segments: 22, power });
  return { root, rows, color, power };
}
function fabricSleeves(upper, lower, style, skin, preview) {
  const cut = style.length,
    volume = style.volume || 1;
  if (cut && !preview) {
    profile(upper, upperSkin, skin, { segments: 20 });
    profile(lower, lowerSkin, skin, { segments: 20 });
  }
  if (cut === 'bare') return {};
  let uRows = upperSleeve.map(([y, x, z]) => [y, x * volume, z * volume]);
  if (style.shape === 'puff') {
    uRows = [
      [-0.33, 0.105, 0.106],
      [-0.318, 0.142, 0.143],
      [-0.274, 0.186, 0.183],
      [-0.184, 0.192, 0.194],
      [-0.076, 0.18, 0.181],
      [0.023, 0.164, 0.169],
      [0.079, 0.114, 0.12],
      [0.103, 0.05, 0.06],
      [0.11, 0.01, 0.013],
    ];
  }
  let upperCut;
  if (cut) {
    upperCut = cut === 'short' ? -0.212 : -0.335;
    const [, rx, rz] = section(uRows, upperCut);
    uRows = [
      [upperCut + 0.013, rx * 0.85, rz * 0.85],
      [upperCut, rx * 0.97, rz * 0.97],
      [upperCut + 0.008, rx, rz],
      ...uRows.filter((r) => r[0] > upperCut + 0.008),
    ];
  }
  const u = armShape(upper, uRows, style.upper);
  if (cut) {
    stripe(u, upperCut + 0.009, upperCut + (cut === 'rolled' ? 0.072 : 0.039), style.cuff, 0.008);
    return { u };
  }
  let lRows = lowerSleeve.map(([y, x, z]) => [y, x * volume, z * volume]);
  if (style.shape === 'bell') {
    lRows = [
      [-0.342, 0.149, 0.143],
      [-0.346, 0.186, 0.18],
      [-0.329, 0.186, 0.181],
      [-0.229, 0.169, 0.165],
      [-0.097, 0.144, 0.148],
      [-0.009, 0.143, 0.143],
      [0.041, 0.125, 0.129],
      [0.078, 0.051, 0.049],
    ];
  } else if (style.shape === 'gathered') {
    lRows = [
      [-0.335, 0.092, 0.094],
      [-0.31, 0.109, 0.108],
      [-0.265, 0.103, 0.106],
      [-0.21, 0.15, 0.15],
      [-0.12, 0.163, 0.16],
      [-0.028, 0.158, 0.154],
      [0.034, 0.131, 0.132],
      [0.079, 0.047, 0.048],
    ];
  } else if (style.shape === 'puff') {
    lRows = lowerSleeve.map(([y, x, z]) => [y, x * 0.84, z * 0.84]);
  }
  const l = armShape(lower, lRows, style.lower || style.upper);
  stripe(l, -0.323, -0.258, style.cuff, 0.007);
  if (style.shape === 'puff') stripe(u, -0.326, -0.296, pale(style.upper, 0.18), 0.007);
  return { u, l };
}
function armLine(s, sign, levels, color, r = 0.008) {
  const pts = levels.map((y) => {
    const [, rx, rz] = section(s.rows, y);
    return [sign * rx * 0.93, y, rz * 0.41];
  });
  cord(s.root, pts, r, color, {
    sides: 6,
    steps: Math.max(6, pts.length * 2),
    out: [sign, 0, 0.24],
  });
}
function sleeveMark(u, side, col, type) {
  const [, rx] = section(u.rows, -0.106);
  const mark = group(u.root, side * rx, -0.106, 0.001);
  mark.rotation.y = (side * PI) / 2;
  if (type === 'rank') {
    for (let i = 0; i < 2; i++)
      cord(
        mark,
        [
          [-0.045, 0.03 - i * 0.037, 0.012],
          [0, 0.055 - i * 0.037, 0.015],
          [0.045, 0.03 - i * 0.037, 0.012],
        ],
        0.009,
        col,
        { sides: 6, steps: 6 },
      );
  } else if (type === 'pocket') {
    patch(mark, col, [0, -0.005, 0], [0.099, 0.139, 0.02], 0.018);
    patch(mark, pale(col, 0.32), [0, 0.033, 0.015], [0.095, 0.034, 0.009], 0.006);
  } else {
    oval(mark, col, [0, 0, 0.004], [0.057, 0.058, 0.01], null, 'soft', true);
    oval(mark, dark(col, 0.48), [0, 0, 0.011], [0.038, 0.039, 0.008], null, 'soft', true);
    cord(
      mark,
      [
        [-0.026, -0.013, 0.023],
        [0, 0.002, 0.024],
        [0.024, 0.016, 0.023],
      ],
      0.005,
      ivory,
      { sides: 5, steps: 5 },
    );
  }
}
const sleeveArtists = {
  varsity({ u, l }, s, c) {
    stripe(l, -0.317, -0.306, ivory, 0.012);
    stripe(l, -0.289, -0.277, ivory, 0.012);
    stripe(u, -0.224, -0.2, pale(c, 0.16), 0.006);
    stripe(u, -0.18, -0.161, pale(c, 0.16), 0.006);
  },
  denim({ u, l }, s, c) {
    armLine(u, s, [-0.341, -0.193, -0.069, 0.025], pale(c, 0.27), 0.004);
    armLine(l, s, [-0.275, -0.151, -0.012], pale(c, 0.23), 0.004);
    const [, rx] = section(l.rows, -0.291);
    oval(l.root, brass, [s * rx, -0.291, 0.014], [0.007, 0.012, 0.012], null, 'metal', true);
  },
  breton({ u, l }, s, c) {
    for (const y of [-0.311, -0.192, -0.074]) stripe(u, y, y + 0.051, c, 0.005);
    for (const y of [-0.214, -0.096]) stripe(l, y, y + 0.051, c, 0.005);
  },
  blazer({ l }, s) {
    for (const y of [-0.3, -0.266, -0.231]) {
      const [, rx] = section(l.rows, y);
      oval(l.root, brass, [s * (rx + 0.005), y, 0.01], [0.006, 0.01, 0.01], null, 'metal', true);
    }
  },
  wrap({ l }, s, c) {
    stripe(l, -0.304, -0.292, ivory, 0.012);
    stripe(l, -0.253, -0.238, pale(c, 0.17), 0.006);
  },
  track({ u, l }, s) {
    armLine(u, s, [-0.347, -0.206, -0.07, 0.043], ivory, 0.013);
    armLine(l, s, [-0.251, -0.172, -0.039, 0.025], ivory, 0.013);
  },
  knight({ u, l }, s, c) {
    const metalShape = [
      [-0.187, 0.143, 0.142],
      [-0.176, 0.18, 0.182],
      [-0.143, 0.2, 0.198],
      [-0.055, 0.203, 0.197],
      [0.031, 0.177, 0.174],
      [0.101, 0.11, 0.116],
      [0.126, 0.044, 0.05],
      [0.13, 0.008, 0.009],
    ];
    const pauldron = armShape(u.root, metalShape, pale(c, 0.13), 0.87);
    stripe(pauldron, -0.169, -0.146, brass, 0.006);
    const vambrace = armShape(
      l.root,
      [
        [-0.313, 0.12, 0.121],
        [-0.301, 0.129, 0.13],
        [-0.153, 0.147, 0.145],
        [-0.1, 0.143, 0.144],
        [-0.079, 0.113, 0.113],
      ],
      c,
      0.83,
    );
    stripe(vambrace, -0.296, -0.279, pale(c, 0.32), 0.005);
    stripe(vambrace, -0.12, -0.107, brass, 0.006);
    sleeveMark(pauldron, s, brass, 'rank');
  },
  spacesuit({ u, l }, s) {
    stripe(u, -0.283, -0.239, '#df9d56', 0.008);
    stripe(l, -0.191, -0.16, '#8997a7', 0.008);
    stripe(l, -0.144, -0.119, '#8997a7', 0.008);
    sleeveMark(u, s, s < 0 ? '#c58364' : '#8aadc2', 'round');
  },
  sailor({ u }) {
    stripe(u, -0.193, -0.185, ivory, 0.013);
    stripe(u, -0.153, -0.142, navy, 0.005);
  },
  cableknit({ u, l }, s, c) {
    for (const shell of [u, l])
      armLine(shell, s, [-0.247, -0.166, -0.059, 0.009], pale(c, 0.15), 0.01);
  },
  crop({ u }, s, c) {
    stripe(u, -0.153, -0.143, pale(c, 0.12), 0.005);
  },
  moto({ u, l }, s, c) {
    for (const y of [-0.202, -0.166, -0.131]) stripe(u, y, y + 0.011, pale(c, 0.1), 0.006);
    armLine(l, s, [-0.297, -0.242, -0.162], silver, 0.005);
  },
  slicker({ u, l }, s, c) {
    stripe(l, -0.239, -0.226, '#e9d9aa', 0.009);
    sleeveMark(u, s, dark(c, 0.26), 'pocket');
  },
  folk({ l }) {
    stripe(l, -0.302, -0.278, '#efb984', 0.012);
    stripe(l, -0.248, -0.23, '#87a798', 0.008);
  },
  turtleneck({ u, l }, s, c) {
    armLine(u, s, [-0.326, -0.187, -0.069, 0.026], pale(c, 0.08), 0.005);
    armLine(l, s, [-0.251, -0.138, -0.026], pale(c, 0.08), 0.005);
  },
  blouse({ u, l }, s, c) {
    armLine(u, s, [-0.287, -0.212, -0.114, -0.039, 0.047], pale(c, 0.13), 0.005);
    stripe(l, -0.307, -0.287, pale(c, 0.28), 0.012);
  },
  ranger({ u }, s, c) {
    sleeveMark(u, s, dark(c, 0.15), 'rank');
  },
  chef({ u }, s, c) {
    stripe(u, -0.319, -0.31, pale(c, 0.3), 0.012);
  },
  bowling({ u }, s, c) {
    stripe(u, -0.194, -0.188, dark(c, 0.36), 0.012);
  },
  mage({ l }) {
    stripe(l, -0.32, -0.301, brass, 0.012);
    stripe(l, -0.252, -0.235, brass, 0.007);
  },
  western({ l }, s) {
    stripe(l, -0.304, -0.294, ivory, 0.012);
    const [, rx] = section(l.rows, -0.277);
    oval(
      l.root,
      brass,
      [s * (rx + 0.007), -0.277, 0.011],
      [0.009, 0.015, 0.015],
      null,
      'metal',
      true,
    );
  },
};
export function drawSleeves(upper, lower, side, id, color, skin, preview = false) {
  const recipe = sleeveRecipes[id];
  if (!recipe) return false;
  const style = recipe(color),
    shells = fabricSleeves(upper, lower, style, skin || '#e5ac80', preview);
  sleeveArtists[id]?.(shells, side, color);
  return true;
}
