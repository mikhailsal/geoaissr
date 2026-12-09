import {
  THREE,
  PI,
  TAU,
  mesh,
  oval,
  strand,
  geometryGrid,
  tint,
  dark,
  faceZ,
  faceStroke,
} from './model-kit.js';

export const eyeStyles = [
  { id: 'classic', name: 'Classic' },
  { id: 'round', name: 'Round' },
  { id: 'almond', name: 'Almond' },
  { id: 'sleepy', name: 'Half-lidded' },
  { id: 'wide', name: 'Wide oval' },
  { id: 'winged', name: 'Winged liner' },
  { id: 'doe', name: 'Doe eyes' },
  { id: 'cat', name: 'Cat eyes' },
  { id: 'star', name: 'Star pupils' },
  { id: 'bead', name: 'Bead eyes' },
];
export const browStyles = [
  { id: 'classic', name: 'Classic arch' },
  { id: 'straight', name: 'Straight' },
  { id: 'bold', name: 'Bold' },
  { id: 'arched', name: 'High arch' },
  { id: 'rounded', name: 'Rounded' },
  { id: 'slim', name: 'Fine line' },
  { id: 'angular', name: 'Angled' },
  { id: 'notched', name: 'Notched' },
  { id: 'feathered', name: 'Feathered' },
  { id: 'none', name: 'No brows' },
];
export const noseStyles = [
  { id: 'button', name: 'Button' },
  { id: 'small', name: 'Petite' },
  { id: 'broad', name: 'Broad' },
  { id: 'upturn', name: 'Upturned' },
  { id: 'straight', name: 'Straight bridge' },
  { id: 'aquiline', name: 'Aquiline' },
  { id: 'round', name: 'Rounded tip' },
  { id: 'softsquare', name: 'Soft square' },
];
export const freckleStyles = [
  { id: 'none', name: 'Clear' },
  { id: 'light', name: 'Light freckles' },
  { id: 'bridge', name: 'Sun-kissed' },
  { id: 'cluster', name: 'Cheek clusters' },
  { id: 'dense', name: 'Full freckles' },
  { id: 'pearl', name: 'Pearl specks' },
];
export const faceMarks = [
  { id: 'none', name: 'No mark' },
  { id: 'spot', name: 'Beauty spot' },
  { id: 'bandage', name: 'Cheek bandage' },
  { id: 'star', name: 'Star stickers' },
  { id: 'heart', name: 'Heart sticker' },
  { id: 'bolt', name: 'Lightning bolt' },
  { id: 'scar', name: 'Fine scar' },
  { id: 'stripes', name: 'Racing stripes' },
  { id: 'constellation', name: 'Constellation' },
  { id: 'whiskers', name: 'Whiskers' },
  { id: 'moon', name: 'Crescent moon' },
  { id: 'daisy', name: 'Daisy' },
  { id: 'birthmark', name: 'Birthmark' },
  { id: 'patches', name: 'Pigment patches' },
];

const chocolate = '#543a2b';
const liner = '#322b38';
const pupil = '#21212b';
const ivory = '#fff2db';

function starPoints(radius, count = 5, inner = 0.45) {
  const points = [];
  for (let i = 0; i < count * 2; i++) {
    const angle = PI / 2 + (i * PI) / count,
      r = i % 2 ? radius * inner : radius;
    points.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  return points;
}

// A nose or cheek is curved enough that a flat sticker will float at its
// corners. Project the entire polygon, including any interior diagonals.
function polygon(parent, points, depth, color) {
  const outline = points.map(([x, y]) => new THREE.Vector2(x, y));
  const triangles = THREE.ShapeUtils.triangulateShape(outline, []);
  const vertices = points.slice(),
    idx = [],
    midpoints = new Map();
  function midpoint(a, b) {
    const key = a < b ? a + ',' + b : b + ',' + a;
    if (midpoints.has(key)) return midpoints.get(key);
    const v = vertices[a],
      w = vertices[b],
      i = vertices.length;
    vertices.push([(v[0] + w[0]) * 0.5, (v[1] + w[1]) * 0.5]);
    midpoints.set(key, i);
    return i;
  }
  function edgeLength(a, b) {
    return (vertices[a][0] - vertices[b][0]) ** 2 + (vertices[a][1] - vertices[b][1]) ** 2;
  }
  function triangulate(a, b, c) {
    const ab = edgeLength(a, b),
      bc = edgeLength(b, c),
      ca = edgeLength(c, a);
    const longest = Math.max(ab, bc, ca);
    if (longest <= 0.036 * 0.036) {
      idx.push(a, b, c);
      return;
    }
    if (longest === bc) {
      [a, b, c] = [b, c, a];
    } else if (longest === ca) {
      [a, b, c] = [c, a, b];
    }
    const middle = midpoint(a, b);
    triangulate(a, middle, c);
    triangulate(middle, b, c);
  }
  for (const [a, b, c] of triangles) {
    const A = points[a],
      B = points[b],
      C = points[c];
    const forward = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]) > 0;
    triangulate(a, forward ? b : c, forward ? c : b);
  }
  const pos = vertices.flatMap(([x, y]) => [x, y, depth(x, y)]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  return mesh(parent, geometry, color);
}

function headDecal(parent, cx, cy, points, color, angle = 0, offset = 0.008) {
  const cs = Math.cos(angle),
    sn = Math.sin(angle);
  const projected = points.map(([x, y]) => [cx + x * cs - y * sn, cy + x * sn + y * cs]);
  return polygon(parent, projected, (x, y) => faceZ(x, y) + offset, color);
}

const eyes = {
  round: {
    width: 0.111,
    height: 0.109,
    irisX: 0.076,
    irisY: 0.083,
    pupilX: 0.046,
    pupilY: 0.057,
    taper: 0,
    tilt: 0,
  },
  almond: {
    width: 0.131,
    height: 0.075,
    irisX: 0.067,
    irisY: 0.059,
    pupilX: 0.039,
    pupilY: 0.043,
    taper: 0.46,
    tilt: 0.13,
  },
  sleepy: {
    width: 0.121,
    height: 0.071,
    irisX: 0.059,
    irisY: 0.04,
    pupilX: 0.039,
    pupilY: 0.032,
    taper: 0.12,
    tilt: 0.035,
    top: 0.45,
    y: -0.015,
  },
  wide: {
    width: 0.142,
    height: 0.091,
    irisX: 0.068,
    irisY: 0.072,
    pupilX: 0.04,
    pupilY: 0.05,
    taper: 0.06,
    tilt: -0.025,
    x: -0.006,
  },
  winged: {
    width: 0.12,
    height: 0.081,
    irisX: 0.064,
    irisY: 0.061,
    pupilX: 0.038,
    pupilY: 0.044,
    taper: 0.43,
    tilt: 0.22,
  },
  doe: {
    width: 0.109,
    height: 0.125,
    irisX: 0.077,
    irisY: 0.096,
    pupilX: 0.046,
    pupilY: 0.065,
    taper: 0.07,
    tilt: -0.065,
  },
  cat: {
    width: 0.137,
    height: 0.076,
    irisX: 0.077,
    irisY: 0.06,
    pupilX: 0.018,
    pupilY: 0.053,
    taper: 0.5,
    tilt: 0.23,
  },
  star: {
    width: 0.111,
    height: 0.113,
    irisX: 0.081,
    irisY: 0.089,
    pupilX: 0.045,
    pupilY: 0.059,
    taper: 0.04,
    tilt: 0,
  },
};

function lens(parent, side, style, width, height, base, depth, color) {
  const sides = 32,
    shells = 5;
  const vertices = [0, 0, base + depth],
    indices = [];
  for (let j = 1; j <= shells; j++) {
    const r = j / shells;
    for (let i = 0; i < sides; i++) {
      const a = (i * TAU) / sides,
        u = Math.cos(a),
        v = Math.sin(a),
        x = r * u * width;
      const upper = v > 0 ? style.top || 1 : 1;
      const y = r * v * height * (1 - style.taper * u * u) * upper + side * x * style.tilt;
      vertices.push(x, y, base + depth * (1 - r * r));
      const here = 1 + (j - 1) * sides + i,
        next = 1 + (j - 1) * sides + ((i + 1) % sides);
      if (j === 1) indices.push(0, here, next);
      else indices.push(here - sides, here, next, next, next - sides, here - sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  mesh(parent, geometry, color, 'gloss');
}

function lid(parent, side, style, id) {
  const { width, height, tilt, taper } = style;
  const points = [];
  for (let i = 0; i <= 8; i++) {
    const u = -0.9 + (1.84 * i) / 8,
      x = width * u;
    const y = height * Math.sqrt(1 - u * u) * (1 - taper * u * u) * (style.top || 1) + x * tilt;
    points.push([side * x, y, 0.028]);
  }
  const thick = id === 'winged' ? 0.013 : 0.008;
  strand(
    parent,
    points,
    [0.001, thick * 0.75, thick, thick * 0.8, 0.003],
    [0.001, 0.004, 0.004, 0.003, 0.001],
    liner,
    { steps: 17, sides: 6 },
  );
  if (id === 'winged') {
    const x = width * 0.78;
    polygon(
      parent,
      [
        [side * x, 0.055],
        [side * (width + 0.045), 0.087],
        [side * (width - 0.006), 0.025],
      ],
      () => 0.031,
      liner,
    );
  }
  if (id === 'doe') {
    for (const [u, length] of [
      [0.56, 0.025],
      [0.78, 0.031],
      [0.92, 0.028],
    ]) {
      const x = width * u,
        y = height * Math.sqrt(1 - u * u) + x * tilt;
      strand(
        parent,
        [
          [side * x, y, 0.025],
          [side * (x + 0.01), y + 0.012, 0.026],
          [side * (x + length), y + length, 0.028],
        ],
        [0.009, 0.006, 0.001],
        [0.003, 0.003, 0.001],
        liner,
        { steps: 7, sides: 5 },
      );
    }
  }
}

export function drawEye(eye, side, id, eyeColor = chocolate) {
  const color = eyeColor || chocolate;
  if (id === 'classic') {
    const original = color.toLowerCase() === chocolate;
    oval(eye, '#332b32', [0, 0, 0.004], [0.084, 0.117, 0.041], null, 'gloss');
    oval(
      eye,
      color,
      [0, original ? -0.024 : -0.006, 0.031],
      [original ? 0.059 : 0.073, original ? 0.074 : 0.101, 0.017],
      null,
      'gloss',
      true,
    );
    oval(
      eye,
      '#241f29',
      [0.0005, 0.012, 0.036],
      [original ? 0.062 : 0.043, original ? 0.083 : 0.067, 0.019],
      null,
      'gloss',
    );
    oval(eye, '#fff9e9', [-0.019, 0.052, 0.053], [0.021, 0.026, 0.006], null, 'gloss', true);
    oval(eye, '#d2b7a5', [0.027, -0.041, 0.049], [0.008, 0.008, 0.003], null, 'gloss', true);
    return;
  }
  if (id === 'bead') {
    oval(eye, dark(color, 0.47), [0, 0, 0.009], [0.057, 0.072, 0.038], null, 'gloss');
    oval(eye, color, [0, -0.007, 0.041], [0.043, 0.047, 0.012], null, 'gloss', true);
    oval(eye, pupil, [0.001, 0.007, 0.049], [0.026, 0.034, 0.008], null, 'gloss', true);
    oval(eye, ivory, [-0.011, 0.024, 0.056], [0.011, 0.014, 0.005], null, 'gloss', true);
    return;
  }
  const style = eyes[id] || eyes.round;
  const { width, height, irisX, irisY, pupilX, pupilY } = style;
  lens(eye, side, style, width, height, 0.012, 0.025, liner);
  lens(eye, side, style, width * 0.925, height * 0.87, 0.018, 0.025, ivory);
  const cx = (style.x || 0) * side,
    cy = style.y || 0;
  oval(eye, dark(color, 0.34), [cx, cy, 0.04], [irisX, irisY, 0.013], null, 'gloss');
  oval(eye, color, [cx, cy - 0.002, 0.049], [irisX * 0.87, irisY * 0.87, 0.012], null, 'gloss');
  if (id === 'star') {
    polygon(
      eye,
      starPoints(0.057).map(([x, y]) => [cx + x, cy + y]),
      () => 0.064,
      pupil,
    );
  } else {
    oval(eye, pupil, [cx, cy + 0.003, 0.056], [pupilX, pupilY, 0.012], null, 'gloss', true);
  }
  const glint = id === 'sleepy' ? 0.01 : 0.015;
  oval(
    eye,
    '#fffaf0',
    [cx - irisX * 0.29, cy + irisY * 0.33, 0.068],
    [glint, glint * 1.15, 0.004],
    null,
    'gloss',
    true,
  );
  oval(
    eye,
    '#dfdacb',
    [cx + irisX * 0.31, cy - irisY * 0.38, 0.063],
    [0.006, 0.006, 0.003],
    null,
    'gloss',
    true,
  );
  if (['almond', 'winged', 'sleepy', 'doe', 'cat'].includes(id)) lid(eye, side, style, id);
}

const browShapes = {
  straight: {
    pts: [
      [0.127, 0.745],
      [0.166, 0.758],
      [0.251, 0.764],
      [0.336, 0.763],
      [0.412, 0.756],
    ],
    w: [0.005, 0.025, 0.024, 0.018, 0.002],
  },
  bold: {
    pts: [
      [0.123, 0.747],
      [0.151, 0.766],
      [0.23, 0.784],
      [0.293, 0.786],
      [0.359, 0.78],
      [0.42, 0.756],
    ],
    w: [0.01, 0.033, 0.04, 0.035, 0.023, 0.003],
  },
  arched: {
    pts: [
      [0.129, 0.735],
      [0.176, 0.756],
      [0.25, 0.798],
      [0.311, 0.812],
      [0.37, 0.792],
      [0.411, 0.762],
    ],
    w: [0.003, 0.016, 0.025, 0.021, 0.012, 0.0015],
  },
  rounded: {
    pts: [
      [0.12, 0.744],
      [0.178, 0.778],
      [0.257, 0.79],
      [0.327, 0.785],
      [0.389, 0.762],
      [0.408, 0.747],
    ],
    w: [0.004, 0.021, 0.029, 0.024, 0.014, 0.001],
  },
  slim: {
    pts: [
      [0.127, 0.757],
      [0.182, 0.773],
      [0.267, 0.79],
      [0.335, 0.786],
      [0.411, 0.757],
    ],
    w: [0.002, 0.008, 0.01, 0.007, 0.001],
  },
  angular: {
    pts: [
      [0.13, 0.727],
      [0.169, 0.741],
      [0.242, 0.773],
      [0.321, 0.805],
      [0.342, 0.797],
      [0.419, 0.754],
    ],
    w: [0.005, 0.027, 0.026, 0.017, 0.015, 0.001],
  },
  feathered: {
    pts: [
      [0.122, 0.746],
      [0.159, 0.759],
      [0.226, 0.78],
      [0.306, 0.79],
      [0.375, 0.777],
      [0.418, 0.757],
    ],
    w: [0.003, 0.022, 0.027, 0.024, 0.014, 0.002],
  },
};
function browCurve(parent, side, pts, widths, color, thickness = 0.015) {
  faceStroke(
    parent,
    pts.map(([x, y]) => [side * x, y]),
    widths,
    widths.map((w) => Math.max(0.001, w * 0.55)),
    color,
    thickness,
  );
}
export function drawBrow(brow, side, id, hairColor) {
  if (id === 'none') return;
  const col = dark(hairColor, 0.1);
  if (id === 'classic') {
    const lift = side < 0 ? 0.011 : 0;
    faceStroke(
      brow,
      [
        [side * 0.128, 0.748 + lift],
        [side * 0.165, 0.759 + lift],
        [side * 0.24, 0.774 + lift],
        [side * 0.309, 0.774 + lift],
        [side * 0.362, 0.765 + lift],
        [side * 0.405, 0.752 + lift],
      ],
      [0.004, 0.019, 0.023, 0.019, 0.013, 0.002],
      [0.003, 0.011, 0.014, 0.011, 0.007, 0.002],
      col,
      0.018,
    );
    return;
  }
  if (id === 'notched') {
    browCurve(
      brow,
      side,
      [
        [0.122, 0.741],
        [0.16, 0.755],
        [0.242, 0.78],
        [0.286, 0.786],
      ],
      [0.005, 0.027, 0.03, 0.02],
      col,
    );
    browCurve(
      brow,
      side,
      [
        [0.313, 0.787],
        [0.34, 0.787],
        [0.385, 0.772],
        [0.42, 0.755],
      ],
      [0.017, 0.023, 0.015, 0.002],
      col,
    );
    return;
  }
  const form = browShapes[id] || browShapes.rounded;
  browCurve(brow, side, form.pts, form.w, col);
  if (id === 'feathered') {
    for (let i = 0; i < 6; i++) {
      const x = 0.145 + 0.033 * i,
        y = 0.767 + 0.025 * Math.sin(((i + 0.5) * PI) / 7);
      browCurve(
        brow,
        side,
        [
          [x, y - 0.014],
          [x + 0.005, y + 0.001],
          [x + 0.016, y + 0.019],
        ],
        [0.003, 0.005, 0.001],
        tint(col, '#c8aa89', 0.045),
        0.022,
      );
    }
  }
}

// Cross-sections start just above the smile and finish on the bridge.
// Each entry gives the height, half-width and forward projection.
const noseRows = {
  small: [
    [0.38, 0.016, 0],
    [0.389, 0.041, 0.031],
    [0.407, 0.057, 0.059],
    [0.427, 0.051, 0.063],
    [0.449, 0.035, 0.037],
    [0.475, 0.02, 0],
  ],
  broad: [
    [0.345, 0.025, 0],
    [0.357, 0.085, 0.035],
    [0.375, 0.117, 0.081],
    [0.404, 0.134, 0.114],
    [0.432, 0.099, 0.109],
    [0.47, 0.06, 0.05],
    [0.535, 0.03, 0],
  ],
  upturn: [
    [0.361, 0.02, 0],
    [0.375, 0.055, 0.039],
    [0.4, 0.086, 0.091],
    [0.425, 0.09, 0.124],
    [0.453, 0.066, 0.103],
    [0.473, 0.042, 0.055],
    [0.518, 0.029, 0],
  ],
  straight: [
    [0.346, 0.023, 0],
    [0.364, 0.054, 0.051],
    [0.385, 0.066, 0.108],
    [0.423, 0.061, 0.117],
    [0.49, 0.053, 0.093],
    [0.556, 0.043, 0.06],
    [0.605, 0.021, 0],
  ],
  aquiline: [
    [0.347, 0.019, 0],
    [0.363, 0.048, 0.063],
    [0.384, 0.058, 0.114],
    [0.42, 0.064, 0.142],
    [0.466, 0.064, 0.146],
    [0.512, 0.054, 0.108],
    [0.566, 0.037, 0.042],
    [0.596, 0.02, 0],
  ],
  round: [
    [0.344, 0.028, 0],
    [0.36, 0.07, 0.045],
    [0.39, 0.096, 0.105],
    [0.426, 0.096, 0.145],
    [0.455, 0.079, 0.126],
    [0.48, 0.053, 0.066],
    [0.526, 0.027, 0],
  ],
  softsquare: [
    [0.352, 0.036, 0],
    [0.365, 0.087, 0.057],
    [0.384, 0.102, 0.095],
    [0.414, 0.101, 0.107],
    [0.449, 0.085, 0.098],
    [0.484, 0.056, 0.056],
    [0.539, 0.032, 0],
  ],
};
function sectionValue(rows, i, t, col) {
  const a = rows[Math.max(0, i - 1)][col],
    b = rows[i][col],
    c = rows[i + 1][col],
    d = rows[Math.min(rows.length - 1, i + 2)][col];
  return (
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t * t +
      (-a + 3 * b - 3 * c + d) * t * t * t)
  );
}
export function drawNose(head, id, skin) {
  if (id === 'button') {
    oval(
      head,
      tint(skin, '#da8e6a', 0.19),
      [0, 0.421, faceZ(0, 0.421) - 0.005],
      [0.086, 0.07, 0.09],
      [0.1, 0, 0],
    );
    return;
  }
  const rows = noseRows[id] || noseRows.small;
  const base = new THREE.Color(skin),
    tip = base.clone().lerp(new THREE.Color('#ca7f64'), 0.135);
  const colors = [];
  const geo = geometryGrid(
    26,
    3 * (rows.length - 1),
    (u, v) => {
      const q = v * (rows.length - 1),
        i = Math.min(Math.floor(q), rows.length - 2),
        f = q - i;
      const y = sectionValue(rows, i, f, 0),
        w = sectionValue(rows, i, f, 1),
        d = Math.max(0, sectionValue(rows, i, f, 2));
      const across = 2 * u - 1,
        x = across * w;
      const shape =
        id === 'softsquare'
          ? Math.pow(1 - Math.pow(Math.abs(across), 3.5), 0.8)
          : Math.pow(1 - across * across, 0.76);
      const depth = d * shape;
      const warm = Math.min(1, depth / 0.07);
      colors.push(
        base.r + (tip.r - base.r) * warm,
        base.g + (tip.g - base.g) * warm,
        base.b + (tip.b - base.b) * warm,
      );
      return [x, y, faceZ(x, y) + depth + 0.002];
    },
    false,
  );
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  mesh(head, geo, skin);
  if (['broad', 'upturn', 'round', 'softsquare'].includes(id)) {
    const wide = id === 'broad' || id === 'softsquare';
    for (const s of [-1, 1]) {
      const x = (wide ? 0.079 : 0.056) * s,
        y = id === 'upturn' ? 0.393 : 0.381;
      const z = faceZ(x, y) + (wide ? 0.049 : 0.053);
      oval(
        head,
        dark(tint(skin, '#ad6458', 0.23), 0.2),
        [x, y, z],
        [wide ? 0.015 : 0.011, 0.007, 0.005],
        [-0.36, s * 0.39, s * -0.12],
        'soft',
        true,
      );
    }
  }
}

function roundedSpots(head, spots, color, depth = 0.0065) {
  if (!spots.length) return;
  const vertices = [],
    index = [],
    sides = 12;
  for (const [x, y, r, stretch = 0.84, angle = 0] of spots) {
    const start = vertices.length / 3,
      cs = Math.cos(angle),
      sn = Math.sin(angle);
    vertices.push(x, y, faceZ(x, y) + depth + 0.001);
    for (let i = 0; i < sides; i++) {
      const a = (i * TAU) / sides,
        dx = r * Math.cos(a),
        dy = r * stretch * Math.sin(a);
      const px = x + dx * cs - dy * sn,
        py = y + dx * sn + dy * cs;
      vertices.push(px, py, faceZ(px, py) + depth);
      index.push(start, start + i + 1, start + ((i + 1) % sides) + 1);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.setIndex(index);
  geom.computeVertexNormals();
  mesh(head, geom, color);
}
const dust = [
  [0.145, 0.432, 0.006],
  [0.182, 0.454, 0.008],
  [0.209, 0.427, 0.006],
  [0.24, 0.447, 0.009],
  [0.269, 0.411, 0.007],
  [0.305, 0.436, 0.009],
  [0.326, 0.402, 0.011],
  [0.35, 0.459, 0.007],
  [0.37, 0.42, 0.012],
  [0.389, 0.384, 0.007],
  [0.41, 0.452, 0.006],
  [0.428, 0.405, 0.011],
  [0.451, 0.44, 0.008],
  [0.479, 0.409, 0.007],
  [0.507, 0.426, 0.005],
];
export function drawFreckles(head, id, skin) {
  if (id === 'none') return;
  if (id === 'light') {
    const original = [
      [0.338, 0.403, 0.008],
      [0.374, 0.425, 0.01],
      [0.41, 0.395, 0.009],
      [0.451, 0.416, 0.006],
      [0.475, 0.389, 0.006],
    ];
    for (const s of [-1, 1])
      original.forEach(([dx, dy, r], i) => {
        const x = s * dx,
          y = dy + (s > 0 && i % 2 ? 0.011 : 0);
        oval(
          head,
          dark(skin, 0.49),
          [x, y, faceZ(x, y) + 0.006],
          [r, r * 0.76, 0.004],
          [0, s * 0.45, 0],
          'soft',
          true,
        );
      });
    return;
  }
  const spots = [];
  const spread = (source, s) => {
    source.forEach(([dx, dy, r], i) => {
      const y = dy + (s > 0 ? 0.009 * Math.sin(i * 2 + 1) : 0);
      spots.push([dx * s, y, r, 0.76 + 0.18 * ((i % 3) / 2), s * (i % 3) * 0.19]);
    });
  };
  for (const s of [-1, 1]) {
    if (id === 'bridge' || id === 'dense') spread(dust, s);
    if (id === 'cluster' || id === 'pearl') {
      const pattern = [
        [0.299, 0.407, 0.01],
        [0.329, 0.435, 0.013],
        [0.356, 0.391, 0.008],
        [0.386, 0.432, 0.014],
        [0.41, 0.406, 0.01],
        [0.438, 0.45, 0.008],
        [0.464, 0.399, 0.009],
      ];
      spread(pattern, s);
    }
    if (id === 'dense') {
      spread(
        [
          [0.219, 0.394, 0.006],
          [0.265, 0.464, 0.007],
          [0.295, 0.387, 0.008],
          [0.322, 0.365, 0.009],
          [0.346, 0.398, 0.006],
          [0.365, 0.349, 0.008],
          [0.399, 0.364, 0.01],
          [0.432, 0.372, 0.007],
          [0.458, 0.354, 0.008],
          [0.491, 0.376, 0.006],
          [0.519, 0.394, 0.005],
        ],
        s,
      );
    }
  }
  roundedSpots(
    head,
    spots,
    id === 'pearl' ? tint(skin, '#fff0cb', 0.74) : dark(skin, id === 'dense' ? 0.57 : 0.52),
  );
}

function softRect(w, h, r) {
  const shape = new THREE.Shape(),
    x = w / 2,
    y = h / 2;
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return shape
    .getPoints(4)
    .slice(0, -1)
    .map((v) => [v.x, v.y]);
}
function star(head, x, y, r, color) {
  headDecal(head, x, y, starPoints(r), color, 0.16);
}
function streak(head, pts, widths, col, extra = 0.009) {
  faceStroke(
    head,
    pts,
    widths,
    widths.map((w) => Math.min(0.0035, w)),
    col,
    extra,
  );
}
function organicPatch(head, x, y, rx, ry, color, phase) {
  const pts = [];
  for (let i = 0; i < 40; i++) {
    const t = (i * TAU) / 40;
    const k =
      1 +
      0.135 * Math.sin(3 * t + phase) +
      0.11 * Math.sin(5 * t - phase) +
      0.045 * Math.cos(8 * t + phase);
    pts.push([Math.cos(t) * rx * k, Math.sin(t) * ry * k]);
  }
  headDecal(head, x, y, pts, color, -0.2, 0.007);
}
export function drawMark(head, id, skin) {
  switch (id) {
    case 'spot':
      roundedSpots(head, [[-0.235, 0.307, 0.02, 0.9]], dark(skin, 0.71));
      break;
    case 'bandage': {
      const x = 0.395,
        y = 0.385,
        angle = -0.3,
        base = '#d99971';
      headDecal(head, x, y, softRect(0.2, 0.077, 0.022), dark(base, 0.34), angle, 0.009);
      headDecal(head, x, y + 0.002, softRect(0.193, 0.069, 0.019), base, angle, 0.013);
      headDecal(head, x, y, softRect(0.072, 0.057, 0.009), '#efcba5', angle, 0.017);
      const holes = [];
      for (const s of [-1, 1])
        for (const dy of [-0.011, 0.011])
          for (const dx of [0.055, 0.071]) {
            const xx = dx * s,
              c = Math.cos(angle),
              n = Math.sin(angle);
            holes.push([x + xx * c - dy * n, y + xx * n + dy * c, 0.003, 0.9]);
          }
      roundedSpots(head, holes, '#a97555', 0.018);
      break;
    }
    case 'star':
      star(head, -0.388, 0.394, 0.065, '#ffd063');
      star(head, -0.468, 0.442, 0.028, '#bf9eff');
      break;
    case 'heart': {
      const contour = [];
      for (let i = 0; i < 50; i++) {
        const t = (-i * TAU) / 50;
        contour.push([
          0.0034 * 16 * Math.sin(t) ** 3,
          0.0037 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
        ]);
      }
      headDecal(head, 0.396, 0.396, contour, '#e27389', -0.15);
      streak(
        head,
        [
          [0.365, 0.407],
          [0.373, 0.419],
          [0.382, 0.421],
        ],
        [0.003, 0.004, 0.001],
        '#ffd3dc',
        0.011,
      );
      break;
    }
    case 'bolt':
      headDecal(
        head,
        -0.409,
        0.404,
        [
          [-0.009, 0.086],
          [0.05, 0.086],
          [0.008, 0.017],
          [0.047, 0.017],
          [-0.057, -0.09],
          [-0.014, -0.011],
          [-0.052, -0.011],
        ],
        '#ffd46a',
        -0.09,
      );
      break;
    case 'scar':
      streak(
        head,
        [
          [0.466, 0.479],
          [0.442, 0.447],
          [0.416, 0.414],
          [0.408, 0.403],
          [0.382, 0.365],
          [0.358, 0.344],
        ],
        [0.001, 0.006, 0.009, 0.006, 0.005, 0.001],
        tint(skin, '#985c62', 0.46),
        0.009,
      );
      streak(
        head,
        [
          [0.46, 0.473],
          [0.432, 0.437],
          [0.411, 0.411],
          [0.391, 0.381],
        ],
        [0.001, 0.0028, 0.002, 0.001],
        tint(skin, '#ffeacf', 0.32),
        0.012,
      );
      break;
    case 'stripes':
      for (const s of [-1, 1]) {
        streak(
          head,
          [
            [s * 0.31, 0.387],
            [s * 0.384, 0.401],
            [s * 0.467, 0.427],
            [s * 0.487, 0.437],
          ],
          [0.002, 0.013, 0.013, 0.002],
          '#647e98',
        );
        streak(
          head,
          [
            [s * 0.329, 0.358],
            [s * 0.398, 0.372],
            [s * 0.474, 0.398],
          ],
          [0.003, 0.009, 0.003],
          '#f9dd9d',
        );
      }
      break;
    case 'constellation': {
      const points = [
        [-0.487, 0.405],
        [-0.445, 0.438],
        [-0.4, 0.39],
        [-0.355, 0.419],
        [-0.305, 0.383],
      ];
      const ink = '#8d91d1';
      for (let i = 1; i < points.length; i++)
        streak(head, [points[i - 1], points[i]], [0.004, 0.004], ink);
      roundedSpots(
        head,
        points.map(([x, y], i) => [x, y, i === 2 ? 0.012 : 0.009, 1]),
        '#eee2ad',
        0.011,
      );
      break;
    }
    case 'whiskers':
      for (const s of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const y = 0.393 - 0.028 * k;
          streak(
            head,
            [
              [s * 0.27, y],
              [s * 0.377, y + 0.008 - 0.008 * k],
              [s * 0.501, y + 0.025 - 0.018 * k],
            ],
            [0.002, 0.006, 0.0015],
            dark(skin, 0.57),
          );
        }
      break;
    case 'moon': {
      const shape = new THREE.Shape();
      shape.moveTo(0.028, 0.064);
      shape.bezierCurveTo(-0.103, 0.081, -0.083, -0.081, 0.042, -0.054);
      shape.bezierCurveTo(-0.022, -0.042, -0.037, 0.022, 0.028, 0.064);
      headDecal(
        head,
        0.396,
        0.395,
        shape
          .getPoints(14)
          .slice(0, -1)
          .map((p) => [p.x, p.y]),
        '#f4ce92',
        0.19,
      );
      star(head, 0.453, 0.43, 0.02, '#f4e7d0');
      break;
    }
    case 'daisy': {
      const x = -0.389,
        y = 0.398,
        petals = [];
      for (let i = 0; i < 6; i++) {
        const angle = (i * TAU) / 6;
        petals.push([x + 0.034 * Math.cos(angle), y + 0.034 * Math.sin(angle), 0.031, 0.52, angle]);
      }
      roundedSpots(head, petals, '#fff0e3', 0.009);
      roundedSpots(head, [[x, y, 0.019, 1]], '#eeac49', 0.014);
      break;
    }
    case 'birthmark':
      organicPatch(head, -0.419, 0.386, 0.068, 0.043, tint(skin, '#a46b63', 0.39), 0.28);
      break;
    case 'patches': {
      const pigment = tint(skin, '#f8ddc2', 0.5);
      organicPatch(head, -0.437, 0.404, 0.095, 0.058, pigment, 0.46);
      organicPatch(head, -0.348, 0.365, 0.03, 0.018, pigment, 1.31);
      organicPatch(head, 0.359, 0.791, 0.084, 0.043, pigment, 2.17);
      break;
    }
  }
}
