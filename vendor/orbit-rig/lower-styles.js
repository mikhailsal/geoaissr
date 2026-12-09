import {
  THREE,
  PI,
  TAU,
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

export const bottoms = [
  { id: 'cargo', name: 'Cargo pants', color: '#414351' },
  { id: 'jeans', name: 'Cuffed jeans', color: '#557998' },
  { id: 'slacks', name: 'Tailored slacks', color: '#695d70' },
  { id: 'joggers', name: 'Cloud joggers', color: '#9b91aa' },
  { id: 'trackpants', name: 'Track pants', color: '#2b6871' },
  { id: 'wideleg', name: 'Wide-leg denim', color: '#678ea8' },
  { id: 'flares', name: 'Bell-bottoms', color: '#94658d' },
  { id: 'shorts', name: 'Chino shorts', color: '#c09a69' },
  { id: 'boardshorts', name: 'Board shorts', color: '#599aaa' },
  { id: 'pleats', name: 'Tennis skirt', color: '#b59bc8' },
  { id: 'kilt', name: 'Tartan kilt', color: '#637f72' },
  { id: 'leggings', name: 'Studio leggings', color: '#705987' },
  { id: 'bloomers', name: 'Gathered bloomers', color: '#aa7f90' },
  { id: 'wrapskirt', name: 'Wrap skirt', color: '#b86968' },
  { id: 'riding', name: 'Riding breeches', color: '#aa8e6a' },
];
export const shoes = [
  { id: 'sneakers', name: 'Orbit sneakers', color: '#464554' },
  { id: 'hightops', name: 'Canvas high-tops', color: '#b55c62' },
  { id: 'combat', name: 'Lace-up boots', color: '#51494f' },
  { id: 'loafers', name: 'Penny loafers', color: '#80574b' },
  { id: 'runners', name: 'Retro runners', color: '#72979b' },
  { id: 'sandals', name: 'Strap sandals', color: '#ab7954' },
  { id: 'skate', name: 'Skate shoes', color: '#747396' },
  { id: 'maryjanes', name: 'Mary Janes', color: '#985d78' },
  { id: 'chelsea', name: 'Chelsea boots', color: '#6e5454' },
  { id: 'moonboots', name: 'Moon boots', color: '#aaaec8' },
  { id: 'moccasins', name: 'Moccasins', color: '#b18560' },
  { id: 'ballet', name: 'Bow flats', color: '#c48d97' },
  { id: 'westernboots', name: 'Western boots', color: '#92684f' },
];

const CARGO = '#414351',
  SNEAKER = '#464554',
  SKIN = '#e5ac80';
const RUBBER = '#ebe4d5',
  GOLD = '#d5ad71',
  METAL = '#bbc2c5';
const pantOptions = { segments: 28, power: 0.86 };
const fine = { sides: 6, steps: 8 };
const skirtKinds = new Set(['pleats', 'kilt', 'wrapskirt']);

// A stripe uses the same section radii as the garment, so its ends stay
// attached to each animated thigh and calf when the knee bends.
function surfaceStrip(parent, rows, angle, angleWidth, color, power = 0.86) {
  const geom = geometryGrid(
    4,
    rows.length - 1,
    (u, v, j) => {
      const [y, rx, rz, cz = 0, cx = 0] = rows[j];
      const a = angle + (u - 0.5) * angleWidth;
      return [
        cx + (rx + 0.003) * signedPow(Math.sin(a), power),
        y,
        cz + (rz + 0.003) * signedPow(Math.cos(a), power),
      ];
    },
    false,
  );
  mesh(parent, geom, color);
}

function waistband(pelvis, color) {
  profile(
    pelvis,
    [
      [0.036, 0.299, 0.174],
      [0.048, 0.316, 0.187],
      [0.091, 0.319, 0.19],
      [0.105, 0.307, 0.182],
    ],
    color,
    { segments: 32, power: 0.85 },
  );
}
function belt(pelvis, color, buckle = GOLD) {
  waistband(pelvis, color);
  patch(pelvis, buckle, [0, 0.068, 0.197], [0.091, 0.049, 0.011], 0.009, null, 'metal');
  patch(pelvis, color, [0.003, 0.068, 0.206], [0.059, 0.024, 0.004], 0.005);
  for (const side of [-1, 1]) {
    patch(pelvis, dark(color, 0.1), [side * 0.219, 0.071, 0.148], [0.028, 0.071, 0.019], 0.006, [
      0,
      side * 0.5,
      0,
    ]);
  }
}
function drawstring(pelvis, color) {
  for (const side of [-1, 1]) {
    oval(
      pelvis,
      '#686065',
      [side * 0.039, 0.047, 0.19],
      [0.013, 0.012, 0.006],
      null,
      'metal',
      true,
    );
    cord(
      pelvis,
      [
        [side * 0.039, 0.05, 0.191],
        [side * 0.03, 0.016, 0.204],
        [side * 0.045, -0.032, 0.19],
        [side * 0.061, -0.06, 0.172],
      ],
      [0.006, 0.009, 0.008, 0.005],
      color,
      fine,
    );
  }
}

// GeoAIssr: `plain` leaves the folds out, for the smooth line the stage animator drapes.
function skirtPoint(id, u, v, offset = 0, plain = false) {
  const angle = u * TAU,
    isWrap = id === 'wrapskirt',
    isTennis = id === 'pleats';
  const lowerY = isWrap ? -0.43 + 0.085 * Math.sin(angle + 0.25) : isTennis ? -0.36 : -0.43;
  const linearX = (isTennis ? 0.485 : isWrap ? 0.449 : 0.458) * (1 - v) + 0.303 * v;
  const linearZ = (isTennis ? 0.295 : isWrap ? 0.302 : 0.283) * (1 - v) + 0.184 * v;
  const folds = isTennis ? 18 : id === 'kilt' ? 14 : 7;
  const crest = plain ? 0.5 : (1 + Math.cos(folds * angle + v * (isWrap ? 0.62 : 0.14))) * 0.5;
  const fold = (isWrap ? 0.018 : 0.036) * (1 - v) ** 0.78 * crest;
  return [
    (linearX + fold + offset) * Math.sin(angle),
    lowerY * (1 - v) + 0.11 * v,
    (linearZ + fold * 0.74 + offset) * Math.cos(angle),
  ];
}
function skirtRibbon(pelvis, id, a0, a1, v0, v1, color, bump = 0.004) {
  const span = Math.abs(a1 - a0);
  const n = Math.max(6, Math.ceil(span * 105));
  mesh(
    pelvis,
    geometryGrid(
      n,
      2,
      (u, v) => skirtPoint(id, a0 + u * (a1 - a0), v0 + (v1 - v0) * v, bump),
      span >= 0.999,
    ),
    color,
  );
}
// GeoAIssr: all that hangs from the waist is a part of its own (`hang`), so that the stage
// animator can drape it over the legs. `ribs` is its smooth line at even angles around the
// figure, as a point on the waist and a point on the hem.
const SKIRT_RIBS = 48;
// GeoAIssr: the inside of the cloth, in shade. Only the outside of a surface is drawn, and a
// skirt lifted by a leg shows its inside.
function lining(geom) {
  const inside = geom.clone(),
    index = inside.getIndex().array;
  for (let i = 0; i < index.length; i += 3)
    [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  const normal = inside.getAttribute('normal').array;
  for (let i = 0; i < normal.length; i++) normal[i] = -normal[i];
  inside.deleteAttribute('color');
  return inside;
}
function drawSkirt(pelvis, id, col) {
  const hang = group(pelvis, 0, 0, 0, true);
  hang.userData.skirt = {
    ribs: Array.from({ length: SKIRT_RIBS }, (_, k) => [
      skirtPoint(id, k / SKIRT_RIBS, 1, 0, true),
      skirtPoint(id, k / SKIRT_RIBS, 0, 0, true),
    ]),
  };
  const detailed = id === 'kilt',
    uCount = detailed ? 144 : 96,
    vCount = detailed ? 30 : 7;
  const geom = geometryGrid(uCount, vCount, (u, v) => skirtPoint(id, u, v));
  if (detailed) {
    const rgb = new Float32Array((uCount + 1) * (vCount + 1) * 3);
    const base = new THREE.Color(col),
      ink = new THREE.Color(dark(col, 0.58));
    const gold = new THREE.Color(tint(col, '#d7be8f', 0.36)),
      mixed = new THREE.Color();
    for (let j = 0; j <= vCount; j++)
      for (let i = 0; i <= uCount; i++) {
        const vertical = i % 18,
          horizontal = j % 10;
        const broad = (vertical < 7 ? 0.46 : 0) + (horizontal < 4 ? 0.3 : 0);
        mixed.copy(base).lerp(ink, broad);
        if (vertical === 11 || horizontal === 6) mixed.lerp(gold, 0.65);
        mixed.toArray(rgb, 3 * (j * (uCount + 1) + i));
      }
    geom.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  }
  mesh(hang, geom, col);
  mesh(hang, lining(geom), dark(col, 0.4));
  if (id === 'pleats') {
    skirtRibbon(hang, id, 0, 1, 0.045, 0.08, CREAM);
    skirtRibbon(hang, id, 0, 1, 0.118, 0.145, pale(col, 0.48));
    waistband(pelvis, dark(col, 0.18));
  } else if (id === 'kilt') {
    belt(pelvis, '#534842');
    // A curved front pouch and straps sit in front of the woven pleats.
    for (const s of [-1, 1]) {
      cord(
        hang,
        [
          [s * 0.193, 0.038, 0.153],
          [s * 0.139, -0.017, 0.207],
          [s * 0.074, -0.076, 0.225],
        ],
        0.009,
        GOLD,
        fine,
      );
    }
    oval(hang, '#745846', [0, -0.121, 0.238], [0.1, 0.097, 0.027], null, 'soft', true);
    oval(hang, '#4d4040', [0, -0.083, 0.256], [0.1, 0.044, 0.018], null, 'soft', true);
    for (const x of [-0.045, 0, 0.045]) {
      cord(
        hang,
        [
          [x, -0.126, 0.264],
          [x, -0.164, 0.267],
          [x, -0.201, 0.26],
        ],
        [0.009, 0.014, 0.006],
        GOLD,
        fine,
      );
    }
  } else {
    waistband(pelvis, dark(col, 0.26));
    const seam = [];
    for (let i = 0; i <= 8; i++) {
      const v = i / 8,
        u = -0.105 + 0.262 * v;
      seam.push(skirtPoint(id, u, v, 0.008));
    }
    cord(hang, seam, [0.007, 0.011, 0.008], pale(col, 0.25), { sides: 6, steps: 18 });
    const bow = group(hang, 0.279, 0.03, 0.165);
    oval(bow, pale(col, 0.18), [0.017, 0, 0], [0.059, 0.023, 0.016], [0, 0, 0.32], 'soft', true);
    cord(
      bow,
      [
        [0.016, 0, 0],
        [0.03, -0.04, 0.015],
        [0.055, -0.094, 0.03],
      ],
      [0.015, 0.017, 0.005],
      pale(col, 0.2),
      fine,
    );
    cord(
      bow,
      [
        [0.004, -0.003, 0.005],
        [-0.014, -0.05, 0.021],
        [-0.01, -0.133, 0.043],
      ],
      [0.014, 0.016, 0.005],
      pale(col, 0.2),
      fine,
    );
  }
}

export function drawWaist(pelvis, id, col = CARGO, skin = SKIN) {
  profile(
    pelvis,
    [
      [-0.151, 0.11, 0.071],
      [-0.12, 0.23, 0.132],
      [-0.054, 0.287, 0.17],
      [0.078, 0.31, 0.182],
      [0.137, 0.295, 0.173],
      [0.149, 0.176, 0.096],
    ],
    skirtKinds.has(id) ? dark(col, 0.4) : col,
    { power: 0.87 },
  );
  if (skirtKinds.has(id)) {
    drawSkirt(pelvis, id, col);
    return;
  }
  if (id === 'cargo') return;
  if (['slacks', 'riding', 'shorts'].includes(id)) {
    belt(pelvis, id === 'riding' ? '#73543d' : dark(col, 0.68), id === 'slacks' ? METAL : GOLD);
  } else {
    waistband(pelvis, dark(col, id === 'jeans' || id === 'wideleg' ? 0.13 : 0.27));
    if (['joggers', 'boardshorts', 'trackpants', 'bloomers'].includes(id)) {
      drawstring(pelvis, id === 'bloomers' ? pale(col, 0.5) : CREAM);
    } else if (['jeans', 'wideleg', 'flares'].includes(id)) {
      oval(pelvis, GOLD, [0, 0.061, 0.195], [0.015, 0.015, 0.008], null, 'metal', true);
      cord(
        pelvis,
        [
          [0.01, 0.038, 0.183],
          [0.023, 0.006, 0.179],
          [0.011, -0.043, 0.17],
        ],
        0.004,
        pale(col, 0.31),
        fine,
      );
    }
  }
}

function cargoLeg(upper, knee, s, col) {
  const original = col.toLowerCase() === CARGO;
  const seam = original ? '#555667' : pale(col, 0.16);
  profile(
    upper,
    [
      [-0.379, 0.131, 0.134],
      [-0.341, 0.145, 0.144],
      [-0.265, 0.158, 0.154],
      [-0.158, 0.17, 0.165],
      [-0.042, 0.172, 0.167],
      [0.091, 0.151, 0.15],
      [0.124, 0.05, 0.066],
    ],
    col,
    { power: 0.83, segments: 24 },
  );
  profile(
    knee,
    [
      [-0.301, 0.109, 0.114],
      [-0.274, 0.126, 0.131],
      [-0.203, 0.132, 0.141],
      [-0.11, 0.144, 0.147],
      [-0.015, 0.146, 0.146],
      [0.047, 0.135, 0.141],
      [0.079, 0.106, 0.111],
    ],
    col,
    { power: 0.85, segments: 24 },
  );
  const p = group(upper, s * 0.146, -0.18, 0.017);
  p.rotation.y = s * 1.29;
  p.rotation.z = s * 0.036;
  patch(p, original ? '#444753' : pale(col, 0.035), [0, 0, 0], [0.166, 0.144, 0.024], 0.02);
  patch(p, seam, [0, 0.036, 0.017], [0.168, 0.06, 0.018], 0.011);
  cord(
    knee,
    [
      [s * 0.074, -0.107, 0.133],
      [s * 0.025, -0.126, 0.147],
      [-s * 0.064, -0.14, 0.13],
    ],
    [0.002, 0.006, 0.001],
    seam,
    { sides: 5, steps: 8 },
  );
  profile(
    knee,
    [
      [-0.289, 0.11, 0.113],
      [-0.282, 0.129, 0.131],
      [-0.224, 0.133, 0.136],
      [-0.218, 0.122, 0.128],
    ],
    original ? '#353641' : dark(col, 0.35),
    { segments: 22 },
  );
}

function bareLeg(upper, knee, skin) {
  profile(
    upper,
    [
      [-0.397, 0.084, 0.087],
      [-0.363, 0.104, 0.106],
      [-0.293, 0.122, 0.124],
      [-0.17, 0.133, 0.134],
      [-0.062, 0.144, 0.142],
      [0.052, 0.128, 0.126],
      [0.106, 0.046, 0.054],
    ],
    skin,
    { segments: 24 },
  );
  profile(
    knee,
    [
      [-0.31, 0.083, 0.089],
      [-0.272, 0.089, 0.091],
      [-0.206, 0.102, 0.109, -0.007],
      [-0.124, 0.115, 0.122, -0.013],
      [-0.071, 0.111, 0.116, -0.003],
      [-0.008, 0.114, 0.116, 0.005],
      [0.04, 0.1, 0.098],
      [0.06, 0.076, 0.078],
    ],
    skin,
    { segments: 24 },
  );
}
function rolledHem(parent, y, rx, rz, col, depth = 0.038) {
  profile(
    parent,
    [
      [y - 0.004, rx * 0.88, rz * 0.88],
      [y, rx, rz],
      [y + 0.008, rx + 0.004, rz + 0.004],
      [y + depth, rx + 0.001, rz + 0.002],
      [y + depth + 0.004, rx * 0.95, rz * 0.95],
    ],
    col,
    pantOptions,
  );
}
function pocketArc(upper, s, col) {
  cord(
    upper,
    [
      [s * 0.016, -0.016, 0.162],
      [s * 0.048, -0.067, 0.165],
      [s * 0.092, -0.096, 0.148],
      [s * 0.143, -0.108, 0.108],
    ],
    [0.003, 0.007, 0.007, 0.002],
    col,
    { sides: 5, steps: 11 },
  );
}
function backPocket(upper, s, col, thread) {
  const p = group(upper, s * 0.021, -0.111, -0.158);
  p.rotation.y = PI - s * 0.18;
  patch(p, dark(col, 0.08), [0, 0, 0.003], [0.147, 0.122, 0.012], 0.015);
  cord(
    p,
    [
      [-0.063, 0.035, 0.012],
      [-0.062, -0.029, 0.014],
      [0, -0.051, 0.015],
      [0.063, -0.029, 0.014],
      [0.063, 0.035, 0.012],
    ],
    0.004,
    thread,
    { sides: 5, steps: 11 },
  );
}
function shorts(upper, knee, s, id, color, skin) {
  bareLeg(upper, knee, skin);
  const board = id === 'boardshorts',
    hem = board ? -0.363 : -0.267;
  const r = board ? 0.17 : 0.159;
  const rows = [
    [hem, 0.143, 0.139],
    [hem + 0.009, r, 0.163],
    [hem + 0.045, r + 0.002, 0.164],
    [-0.142, 0.173, 0.166],
    [-0.026, 0.17, 0.168],
    [0.082, 0.151, 0.146],
    [0.116, 0.064, 0.067],
  ];
  profile(upper, rows, color, pantOptions);
  if (board) {
    surfaceStrip(upper, rows, s * 1.22, 0.48, pale(color, 0.51));
    surfaceStrip(upper, rows, s * 1.025, 0.075, dark(color, 0.31));
    rolledHem(upper, hem, r + 0.001, 0.164, dark(color, 0.17), 0.016);
    const label = group(upper, s * 0.13, hem + 0.073, 0.11);
    label.rotation.y = s * 0.72;
    patch(label, CREAM, [0, 0, 0], [0.057, 0.029, 0.007], 0.006);
  } else {
    rolledHem(upper, hem, r + 0.006, 0.167, pale(color, 0.13), 0.047);
    pocketArc(upper, s, dark(color, 0.32));
    backPocket(upper, s, color, pale(color, 0.16));
  }
}
function kneeBloomers(upper, knee, s, col, skin) {
  bareLeg(upper, knee, skin);
  const rows = [
    [-0.375, 0.123, 0.127],
    [-0.344, 0.152, 0.151],
    [-0.302, 0.171, 0.17],
    [-0.229, 0.186, 0.184, 0, s * 0.012],
    [-0.13, 0.191, 0.182, 0, s * 0.014],
    [-0.045, 0.175, 0.167],
    [0.078, 0.146, 0.146],
    [0.11, 0.072, 0.075],
  ];
  profile(upper, rows, col, pantOptions);
  profile(
    knee,
    [
      [-0.071, 0.105, 0.106],
      [-0.053, 0.136, 0.135],
      [-0.011, 0.151, 0.151],
      [0.046, 0.142, 0.146],
      [0.08, 0.124, 0.127],
    ],
    col,
    pantOptions,
  );
  rolledHem(knee, -0.076, 0.125, 0.128, dark(col, 0.25), 0.043);
  for (const a of [0.46, 0.84, 1.23]) {
    const ang = s * a;
    cord(
      upper,
      [
        [0.164 * Math.sin(ang), -0.327, 0.159 * Math.cos(ang)],
        [0.18 * Math.sin(ang), -0.263, 0.178 * Math.cos(ang)],
        [0.184 * Math.sin(ang), -0.195, 0.184 * Math.cos(ang)],
      ],
      [0.003, 0.006, 0.001],
      pale(col, 0.13),
      fine,
    );
  }
  oval(
    knee,
    pale(col, 0.35),
    [s * 0.122, -0.047, 0.033],
    [0.027, 0.022, 0.014],
    null,
    'soft',
    true,
  );
}

const fit = {
  jeans: { hip: 0.169, knee: 0.15, calf: 0.137, hem: 0.13, length: -0.286 },
  slacks: { hip: 0.172, knee: 0.148, calf: 0.137, hem: 0.125, length: -0.29 },
  joggers: { hip: 0.18, knee: 0.162, calf: 0.157, hem: 0.114, length: -0.279 },
  trackpants: { hip: 0.176, knee: 0.162, calf: 0.154, hem: 0.136, length: -0.278 },
  wideleg: { hip: 0.182, knee: 0.182, calf: 0.187, hem: 0.191, length: -0.314, spread: 0.018 },
  flares: { hip: 0.16, knee: 0.131, calf: 0.161, hem: 0.211, length: -0.323, spread: 0.025 },
  leggings: { hip: 0.152, knee: 0.119, calf: 0.12, hem: 0.095, length: -0.258 },
  riding: { hip: 0.2, knee: 0.137, calf: 0.121, hem: 0.107, length: -0.282, spread: 0.008 },
};
function pantsSections(shape, s) {
  const { hip, knee, calf, hem, length, spread = 0 } = shape;
  const upper = [
    [-0.385, knee * 0.88, knee * 0.87, 0, s * spread * 0.3],
    [-0.348, knee, knee * 0.99, 0, s * spread * 0.3],
    [-0.254, hip * 0.94, hip * 0.92, 0, s * spread * 0.55],
    [-0.15, hip, hip * 0.98, 0, s * spread * 0.62],
    [-0.046, hip * 0.99, hip * 0.97, 0, s * spread * 0.3],
    [0.071, 0.152, 0.147],
    [0.115, 0.078, 0.082],
  ];
  const lower = [
    [length, 0.94 * hem, 0.92 * hem, 0, s * spread],
    [length + 0.012, hem, hem * 0.98, 0, s * spread],
    [length + 0.061, (hem + calf) * 0.5, (hem + calf) * 0.49, 0, s * spread * 0.85],
    [-0.12, calf, calf * 1.02, -0.006, s * spread * 0.48],
    [-0.022, knee, knee * 1.01, 0, s * spread * 0.3],
    [0.043, knee * 0.95, knee * 0.98, 0, s * spread * 0.26],
    [0.071, knee * 0.75, knee * 0.77],
  ];
  return { upper, lower };
}
export function drawLeg(upper, knee, side, id, col = CARGO, skin = SKIN) {
  if (id === 'cargo') {
    cargoLeg(upper, knee, side, col);
    return;
  }
  if (skirtKinds.has(id)) {
    bareLeg(upper, knee, skin);
    return;
  }
  if (id === 'shorts' || id === 'boardshorts') {
    shorts(upper, knee, side, id, col, skin);
    return;
  }
  if (id === 'bloomers') {
    kneeBloomers(upper, knee, side, col, skin);
    return;
  }
  const shape = fit[id];
  if (!shape) {
    cargoLeg(upper, knee, side, col);
    return;
  }
  const rows = pantsSections(shape, side);
  profile(upper, rows.upper, col, pantOptions);
  profile(knee, rows.lower, col, pantOptions);
  const { length, hem } = shape;
  if (id === 'jeans' || id === 'wideleg') {
    const thread = tint(col, '#d7ac78', id === 'jeans' ? 0.52 : 0.29);
    pocketArc(upper, side, thread);
    backPocket(upper, side, col, thread);
    surfaceStrip(upper, rows.upper, side * 1.27, 0.034, thread);
    surfaceStrip(knee, rows.lower, side * 1.27, 0.034, thread);
    if (id === 'jeans') {
      rolledHem(knee, length, hem + 0.007, hem + 0.004, pale(col, 0.22), 0.045);
      oval(upper, GOLD, [side * 0.112, -0.084, 0.137], [0.008, 0.008, 0.004], null, 'metal', true);
    } else {
      surfaceStrip(knee, rows.lower, side * 0.51, 0.045, pale(col, 0.12));
    }
  } else if (id === 'joggers') {
    rolledHem(knee, length - 0.001, 0.119, 0.12, dark(col, 0.29), 0.058);
    for (const y of [length + 0.01, length + 0.028])
      rolledHem(knee, y, 0.122, 0.122, pale(col, 0.08), 0.004);
    pocketArc(upper, side, dark(col, 0.3));
  } else if (id === 'trackpants') {
    for (const [parent, section] of [
      [upper, rows.upper],
      [knee, rows.lower],
    ]) {
      surfaceStrip(parent, section, side * 1.1, 0.18, CREAM);
      surfaceStrip(parent, section, side * 1.34, 0.083, pale(col, 0.64));
    }
    rolledHem(knee, length, 0.142, 0.136, dark(col, 0.25), 0.025);
  } else if (id === 'slacks') {
    surfaceStrip(upper, rows.upper, side * 0.042, 0.057, pale(col, 0.095));
    surfaceStrip(knee, rows.lower, side * 0.042, 0.054, pale(col, 0.095));
    const p = group(upper, side * 0.049, -0.06, -0.158);
    p.rotation.y = PI - side * 0.25;
    patch(p, dark(col, 0.37), [0, 0, 0], [0.145, 0.017, 0.006], 0.004);
    cord(
      upper,
      [
        [side * 0.071, -0.018, 0.15],
        [side * 0.115, -0.085, 0.131],
        [side * 0.146, -0.133, 0.104],
      ],
      [0.003, 0.007, 0.002],
      dark(col, 0.27),
      fine,
    );
  } else if (id === 'flares') {
    const g = geometryGrid(
      4,
      rows.lower.length - 1,
      (u, v, j) => {
        const r = rows.lower[j],
          a = side * 1.06 + (u - 0.5) * (0.02 + 0.88 * (1 - v) ** 2);
        return [
          (r[4] || 0) + (r[1] + 0.004) * signedPow(Math.sin(a), 0.86),
          r[0],
          (r[3] || 0) + (r[2] + 0.004) * signedPow(Math.cos(a), 0.86),
        ];
      },
      false,
    );
    mesh(knee, g, tint(col, '#c4a695', 0.34));
    pocketArc(upper, side, pale(col, 0.27));
  } else if (id === 'leggings') {
    surfaceStrip(upper, rows.upper, side * 1.11, 0.54, dark(col, 0.29));
    surfaceStrip(knee, rows.lower, side * 1.09, 0.56, dark(col, 0.29));
    for (const y of [-0.214, -0.177]) {
      cord(
        knee,
        [
          [side * 0.11, y, 0.03],
          [side * 0.086, y + 0.018, 0.086],
          [side * 0.045, y + 0.032, 0.11],
        ],
        [0.003, 0.007, 0.002],
        pale(col, 0.43),
        fine,
      );
    }
  } else if (id === 'riding') {
    oval(
      upper,
      tint(col, '#704737', 0.61),
      [side * 0.023, -0.283, 0.126],
      [0.097, 0.108, 0.021],
      [-0.13, side * 0.09, side * 0.12],
      'soft',
      true,
    );
    oval(
      knee,
      tint(col, '#704737', 0.56),
      [side * 0.022, -0.035, 0.123],
      [0.088, 0.076, 0.016],
      [0.08, side * 0.1, side * 0.12],
      'soft',
      true,
    );
    pocketArc(upper, side, dark(col, 0.4));
    rolledHem(knee, length, 0.111, 0.111, dark(col, 0.31), 0.035);
  }
}

function legacyShoe(ankle, s, col, accent) {
  const sole = [
    [-0.198, 0.145, 0.205, 0.049],
    [-0.191, 0.166, 0.232, 0.07],
    [-0.173, 0.177, 0.246, 0.078],
    [-0.117, 0.18, 0.251, 0.082],
    [-0.097, 0.175, 0.243, 0.08],
  ];
  profile(ankle, sole, '#ecdfc6', { power: 0.75, segments: 32 });
  profile(
    ankle,
    [
      [-0.199, 0.001, 0.001, 0.056],
      [-0.199, 0.144, 0.211, 0.063],
      [-0.194, 0.166, 0.236, 0.071],
      [-0.178, 0.173, 0.242, 0.075],
    ],
    '#554f50',
    { power: 0.76, segments: 30 },
  );
  profile(
    ankle,
    [
      [-0.115, 0.175, 0.245, 0.08],
      [-0.09, 0.177, 0.243, 0.079],
      [-0.051, 0.17, 0.227, 0.072],
      [-0.006, 0.16, 0.202, 0.06],
      [0.05, 0.145, 0.159, 0.01],
      [0.087, 0.127, 0.128, -0.016],
      [0.093, 0.099, 0.1, -0.019],
    ],
    col,
    { power: 0.82, segments: 32 },
  );
  oval(ankle, '#d4c5b2', [0, -0.075, 0.226], [0.158, 0.053, 0.096], [0.09, 0, 0]);
  patch(
    ankle,
    col.toLowerCase() === SNEAKER ? '#6b6265' : pale(col, 0.14),
    [0, -0.018, 0.195],
    [0.174, 0.135, 0.022],
    0.045,
    [-0.65, 0, 0],
  );
  for (let k = 0; k < 3; k++) {
    const y = -0.053 + k * 0.025,
      z = 0.23 - k * 0.017;
    cord(
      ankle,
      [
        [-0.066, y, z],
        [0, y + 0.008, z + 0.011],
        [0.066, y, z],
      ],
      [0.006, 0.009, 0.006],
      CREAM,
      fine,
    );
  }
  const side = group(ankle, s * 0.158, -0.048, 0.061);
  side.rotation.y = (s * PI) / 2;
  strand(
    side,
    [
      [-s * 0.082, -0.025, 0.005],
      [-s * 0.032, -0.007, 0.009],
      [s * 0.03, 0.024, 0.011],
      [s * 0.078, 0.035, 0.01],
    ],
    [0.007, 0.019, 0.018, 0.006],
    [0.002, 0.007, 0.006, 0.002],
    pale(accent, 0.15),
    { steps: 10 },
  );
  patch(ankle, pale(accent, 0.11), [0, 0.069, -0.123], [0.054, 0.071, 0.014], 0.008, [0.1, 0, 0]);
}

const shoeOptions = { power: 0.82, segments: 32 };
function sole(ankle, rx, rz, cz, top, color, edge, opts = {}) {
  const power = opts.power || 0.78,
    edgeTop = opts.edgeTop || -0.177;
  profile(
    ankle,
    [
      [-0.198, 0.001, 0.001, cz],
      [-0.198, rx * 0.88, rz * 0.89, cz],
      [-0.191, rx * 0.95, rz * 0.96, cz],
      [edgeTop, rx, rz, cz],
      [top - 0.008, rx * 1.008, rz, cz],
      [top, rx * 0.985, rz * 0.991, cz],
      [top, 0.004, 0.004, cz],
    ],
    color,
    { segments: 32, power },
  );
  if (edge)
    profile(
      ankle,
      [
        [-0.197, rx * 0.905, rz * 0.912, cz],
        [-0.191, rx * 0.961, rz * 0.972, cz],
        [edgeTop + 0.001, rx * 1.004, rz * 1.004, cz],
      ],
      edge,
      { segments: 32, power },
    );
}
function shell(ankle, rows, col, surface = 'soft') {
  profile(ankle, rows, col, { ...shoeOptions, surface });
  return rows;
}
function radiusAt(rows, y) {
  if (y <= rows[0][0]) return rows[0];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i];
    if (y > b[0]) continue;
    const v = (y - a[0]) / (b[0] - a[0] || 1);
    return [
      y,
      a[1] + (b[1] - a[1]) * v,
      a[2] + (b[2] - a[2]) * v,
      (a[3] || 0) + ((b[3] || 0) - (a[3] || 0)) * v,
    ];
  }
  return rows[rows.length - 1];
}
function frontZ(rows, x, y, offset = 0.006) {
  const [, rx, rz, cz = 0] = radiusAt(rows, y);
  const power = 2 / shoeOptions.power;
  return cz + rz * Math.max(0.0001, 1 - Math.pow(Math.abs(x) / rx, power)) ** (1 / power) + offset;
}
function onVamp(rows, xy, bump = 0.007) {
  return xy.map(([x, y]) => [x, y, frontZ(rows, x, y, bump)]);
}
function arcBand(ankle, rows, angle0, angle1, minY, maxY, col, offset = 0.004) {
  const geom = geometryGrid(
    24,
    4,
    (u, v) => {
      const a = angle0 + (angle1 - angle0) * u;
      const y = minY + (maxY - minY) * v;
      const [, rx, rz, cz = 0] = radiusAt(rows, y);
      return [
        (rx + offset) * signedPow(Math.sin(a), shoeOptions.power),
        y,
        cz + (rz + offset) * signedPow(Math.cos(a), shoeOptions.power),
      ];
    },
    false,
  );
  mesh(ankle, geom, col);
}
function laces(
  ankle,
  rows,
  low,
  high,
  count,
  width,
  color,
  { flat = false, eyelets = false } = {},
) {
  const step = (high - low) / count,
    rad = flat ? 0.011 : 0.006;
  for (let k = 0; k < count; k++) {
    const lo = low + k * step,
      hi = lo + step * 0.8;
    const w = width * (1 - (0.11 * k) / count);
    if (flat) {
      strand(
        ankle,
        onVamp(
          rows,
          [
            [-w, lo],
            [0, (lo + hi) / 2 + 0.004],
            [w, hi],
          ],
          0.012,
        ),
        [0.009, 0.013, 0.009],
        [0.005, 0.006, 0.004],
        color,
        fine,
      );
    } else {
      for (const side of [-1, 1]) {
        cord(
          ankle,
          onVamp(
            rows,
            [
              [side * -w, lo],
              [0, (lo + hi) / 2],
              [side * w, hi],
            ],
            side > 0 ? 0.016 : 0.008,
          ),
          [rad, rad * 1.2, rad],
          color,
          fine,
        );
      }
    }
    if (eyelets)
      for (const side of [-1, 1]) {
        const x = side * w,
          z = frontZ(rows, x, lo, 0.004);
        oval(ankle, METAL, [x, lo, z], [0.012, 0.01, 0.005], [0, side * 0.24, 0], 'metal', true);
      }
  }
}
function vampStitch(ankle, rows, color, width = 0.108) {
  const line = [
    [-width, -0.04],
    [-width * 1.08, -0.06],
    [-width * 0.86, -0.083],
    [-width * 0.43, -0.098],
    [0, -0.104],
    [width * 0.43, -0.098],
    [width * 0.86, -0.083],
    [width * 1.08, -0.06],
    [width, -0.04],
  ];
  cord(ankle, onVamp(rows, line), 0.005, color, { sides: 5, steps: 20 });
}
function backTab(ankle, y, z, color) {
  strand(
    ankle,
    [
      [0, y - 0.066, z],
      [0, y - 0.01, z - 0.018],
      [0, y + 0.022, z - 0.011],
      [0, y + 0.027, z + 0.009],
      [0, y - 0.005, z + 0.018],
    ],
    [0.016, 0.02, 0.02, 0.02, 0.016],
    [0.006, 0.007, 0.007, 0.007, 0.006],
    color,
    { out: [0, 0, -1], sides: 6, steps: 12 },
  );
}
function clothShoe(ankle, s, id, col, accent) {
  const tall = id === 'hightops',
    chunky = id === 'skate',
    rx = chunky ? 0.184 : tall ? 0.172 : 0.175;
  const bottom = tall ? -0.128 : chunky ? -0.122 : -0.125;
  sole(
    ankle,
    rx,
    0.245,
    0.071,
    bottom,
    id === 'runners' ? '#e8e3d7' : RUBBER,
    chunky ? '#947a61' : dark(col, 0.52),
  );
  const rows = [
    [bottom - 0.001, rx * 0.96, 0.238, 0.071],
    [-0.095, rx, 0.231, 0.067],
    [-0.061, rx * 0.98, 0.219, 0.056],
    [-0.022, rx * 0.92, 0.183, 0.035],
    [0.012, rx * 0.83, 0.15, 0.012],
    [0.058, rx * 0.75, 0.128, -0.01],
  ];
  if (tall)
    rows.push(
      [0.136, 0.136, 0.13, -0.013],
      [0.166, 0.143, 0.136, -0.012],
      [0.173, 0.122, 0.113, -0.012],
    );
  else if (chunky) rows.push([0.084, 0.139, 0.136, -0.012], [0.091, 0.116, 0.109, -0.014]);
  else rows.push([0.071, 0.121, 0.115, -0.012], [0.079, 0.108, 0.103, -0.012]);
  shell(ankle, rows, col);
  if (tall) {
    oval(ankle, CREAM, [0, -0.076, 0.207], [0.147, 0.047, 0.104], [0.075, 0, 0]);
    arcBand(ankle, rows, -1.24, 1.24, -0.103, -0.096, dark(col, 0.4));
    arcBand(ankle, rows, -PI, PI, 0.145, 0.161, pale(col, 0.25));
    laces(ankle, rows, -0.038, 0.142, 5, 0.07, CREAM, { eyelets: true });
    const p = group(ankle, s * 0.139, 0.077, -0.04);
    p.rotation.y = (s * PI) / 2;
    oval(p, CREAM, [0, 0, 0], [0.048, 0.049, 0.008], null, 'soft', true);
    patch(p, dark(col, 0.23), [0, 0, 0.009], [0.031, 0.031, 0.005], 0.004, [0, 0, PI * 0.25]);
    backTab(ankle, 0.172, -0.145, pale(col, 0.22));
  } else if (chunky) {
    // The contrasting upper panels use the actual shoe surface.
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 5; k++) {
        if ((row + k) % 2) continue;
        const a = s > 0 ? 0.69 + k * 0.24 : -1.89 + k * 0.24;
        arcBand(ankle, rows, a, a + 0.24, -0.09 + row * 0.041, -0.049 + row * 0.041, CREAM);
      }
    }
    arcBand(ankle, rows, -1.12, 1.12, -0.11, -0.1, dark(col, 0.26));
    laces(ankle, rows, -0.052, 0.05, 3, 0.083, CREAM, { flat: true });
    const tongue = group(ankle, 0, 0.061, 0.115);
    patch(tongue, dark(col, 0.27), [0, 0, 0], [0.118, 0.055, 0.012], 0.011, [-0.31, 0, 0]);
    patch(tongue, pale(col, 0.35), [0, 0.008, 0.01], [0.065, 0.011, 0.004], 0.003, [-0.31, 0, 0]);
    backTab(ankle, 0.087, -0.144, dark(col, 0.2));
  } else {
    arcBand(ankle, rows, -1.2, 1.2, -0.108, -0.088, pale(col, 0.29));
    arcBand(ankle, rows, PI - 0.76, PI + 0.76, -0.075, 0.026, dark(col, 0.36));
    const clip = group(ankle, s * 0.157, -0.047, -0.006);
    clip.rotation.y = s * 1.32;
    strand(
      clip,
      [
        [-s * 0.109, -0.036, 0.001],
        [-s * 0.048, -0.008, 0.009],
        [s * 0.008, 0.016, 0.012],
        [s * 0.086, 0.004, 0],
      ],
      [0.007, 0.025, 0.018, 0.003],
      [0.003, 0.007, 0.007, 0.002],
      pale(col, 0.61),
      { steps: 12, sides: 7 },
    );
    strand(
      clip,
      [
        [-s * 0.073, -0.041, 0.006],
        [-s * 0.016, -0.019, 0.012],
        [s * 0.041, -0.007, 0.011],
      ],
      [0.004, 0.011, 0.002],
      [0.002, 0.004, 0.002],
      tint(col, accent, 0.55),
      fine,
    );
    laces(ankle, rows, -0.039, 0.054, 4, 0.061, CREAM);
    for (const x of [-0.047, 0, 0.047]) {
      const y = -0.061;
      oval(
        ankle,
        dark(col, 0.25),
        [x, y, frontZ(rows, x, y, 0.006)],
        [0.006, 0.006, 0.003],
        null,
        'soft',
        true,
      );
    }
    backTab(ankle, 0.076, -0.13, pale(col, 0.51));
  }
}

function lugTread(ankle, s, col) {
  // Set into the edge of the sole, clear of the turntable.
  for (const z of [-0.092, -0.015, 0.066, 0.145, 0.212]) {
    const x = s * (0.167 - (0.04 * Math.abs(z - 0.055)) / 0.17);
    patch(ankle, col, [x, -0.172, z], [0.034, 0.033, 0.051], 0.007, [0, s * 0.05, 0]);
  }
}
function boots(ankle, s, id, col, accent) {
  const ice = id === 'moonboots',
    western = id === 'westernboots',
    chelsea = id === 'chelsea';
  const w = ice ? 0.194 : western ? 0.159 : 0.174;
  const z = western ? 0.25 : ice ? 0.259 : 0.239,
    cz = western ? 0.091 : 0.067;
  const base = ice ? -0.114 : western ? -0.15 : -0.143;
  const tread = ice ? '#62647b' : western ? '#74533e' : chelsea ? '#4b4142' : '#33313a';
  sole(ankle, w, z, cz, base, western ? '#987350' : ice ? '#bcbac9' : tread, dark(tread, 0.5));
  if (!western && !chelsea) lugTread(ankle, s, dark(tread, 0.33));
  const rows = [
    [base - 0.002, w * 0.975, z * 0.98, cz],
    [-0.1, w, z * 0.96, cz * 0.93],
    [-0.065, w * 0.965, z * 0.91, cz * 0.84],
    [-0.013, w * 0.89, z * 0.72, cz * 0.48],
    [0.036, w * 0.81, z * 0.57, 0],
    [0.093, w * (ice ? 0.89 : 0.83), ice ? 0.153 : 0.136, -0.009],
  ];
  if (ice)
    rows.push(
      [0.141, 0.181, 0.174, -0.009],
      [0.188, 0.184, 0.174, -0.01],
      [0.212, 0.165, 0.153, -0.012],
      [0.213, 0.127, 0.118, -0.012],
    );
  else if (western) rows.push([0.132, 0.145, 0.143, -0.01], [0.174, 0.157, 0.149, -0.009]);
  else if (chelsea)
    rows.push(
      [0.128, 0.145, 0.14, -0.008],
      [0.153, 0.143, 0.139, -0.01],
      [0.156, 0.116, 0.112, -0.01],
    );
  else
    rows.push(
      [0.153, 0.154, 0.15, -0.011],
      [0.182, 0.157, 0.15, -0.011],
      [0.187, 0.129, 0.121, -0.011],
    );
  shell(ankle, rows, col, chelsea ? 'gloss' : 'soft');
  if (ice) {
    for (const [lo, hi] of [
      [0.047, 0.068],
      [0.122, 0.148],
      [0.169, 0.194],
    ]) {
      const [, rx, rz, c] = radiusAt(rows, (lo + hi) / 2);
      profile(
        ankle,
        [
          [lo, rx * 0.99, rz * 0.99, c],
          [lo + 0.006, rx + 0.008, rz + 0.008, c],
          [hi - 0.005, rx + 0.008, rz + 0.008, c],
          [hi, rx, rz, c],
        ],
        pale(col, 0.12),
        shoeOptions,
      );
    }
    for (const [low, high] of [
      [-0.04, -0.015],
      [0.079, 0.105],
    ])
      arcBand(ankle, rows, -1.6, 1.6, low, high, dark(col, 0.37), 0.009);
    const tag = group(ankle, s * 0.169, 0.094, 0.028);
    tag.rotation.y = s * 1.39;
    patch(tag, pale(accent, 0.2), [0, 0, 0.008], [0.085, 0.063, 0.019], 0.013);
    patch(tag, CREAM, [0, 0, 0.02], [0.05, 0.015, 0.004], 0.004);
  } else if (western) {
    const crown = geometryGrid(48, 5, (u, v) => {
      const a = u * TAU,
        r = 0.154 + 0.007 * v;
      return [
        r * Math.sin(a),
        0.168 + v * (0.041 + 0.07 * Math.abs(Math.sin(a)) ** 2),
        -0.009 + (r - 0.008) * Math.cos(a),
      ];
    });
    mesh(ankle, crown, col);
    const piping = pale(col, 0.36);
    for (const side of [-1, 1]) {
      cord(
        ankle,
        [
          [side * 0.109, 0.195, 0.103],
          [side * 0.076, 0.142, 0.126],
          [side * 0.066, 0.128, 0.132],
          [side * 0.031, 0.154, 0.141],
          [0, 0.122, 0.145],
        ],
        [0.004, 0.007, 0.006, 0.006, 0.003],
        piping,
        { sides: 6, steps: 12 },
      );
    }
    const p = group(ankle, s * 0.143, 0.181, 0.005);
    p.rotation.y = (s * PI) / 2;
    patch(p, dark(col, 0.21), [0, 0.016, 0.006], [0.037, 0.105, 0.013], 0.008);
    oval(p, GOLD, [0, 0.031, 0.017], [0.009, 0.01, 0.004], null, 'metal', true);
    vampStitch(ankle, rows, piping, 0.097);
  } else if (chelsea) {
    const panel = group(ankle, s * 0.139, 0.075, -0.015);
    panel.rotation.y = (s * PI) / 2;
    patch(panel, dark(col, 0.59), [0, 0, 0.003], [0.126, 0.129, 0.013], 0.023, [0, 0, s * 0.1]);
    for (const dy of [-0.034, -0.012, 0.01, 0.032])
      patch(panel, pale(dark(col, 0.55), 0.06), [0, dy, 0.011], [0.091, 0.006, 0.003], 0.002);
    arcBand(ankle, rows, PI - 0.76, PI + 0.76, -0.062, 0.073, dark(col, 0.21));
    arcBand(ankle, rows, -1.23, 1.23, -0.086, -0.079, pale(col, 0.12));
    backTab(ankle, 0.159, -0.142, pale(col, 0.24));
  } else {
    laces(ankle, rows, -0.041, 0.151, 6, 0.077, '#c9b79c', { eyelets: true });
    arcBand(ankle, rows, -1.2, 1.2, -0.09, -0.081, dark(col, 0.3));
    arcBand(ankle, rows, PI - 0.98, PI + 0.98, 0.135, 0.161, pale(col, 0.12));
    backTab(ankle, 0.191, -0.156, pale(col, 0.21));
  }
}

function bareFoot(ankle, skin) {
  const rows = [
    [-0.164, 0.103, 0.174, 0.067],
    [-0.146, 0.143, 0.212, 0.07],
    [-0.108, 0.151, 0.217, 0.066],
    [-0.077, 0.143, 0.193, 0.054],
    [-0.048, 0.128, 0.157, 0.038],
    [-0.012, 0.11, 0.12, 0.018],
    [0.043, 0.094, 0.094, 0],
    [0.093, 0.092, 0.092, -0.008],
  ];
  shell(ankle, rows, skin);
  return rows;
}
function footSurface(rows, angle, y, clearance = 0) {
  const [, rx, rz, cz = 0] = radiusAt(rows, y);
  return [
    (rx + clearance) * signedPow(Math.sin(angle), shoeOptions.power),
    y,
    cz + (rz + clearance) * signedPow(Math.cos(angle), shoeOptions.power),
  ];
}
function instepStrap(ankle, foot, frontY, sideY, height, skew, col) {
  const geom = geometryGrid(
    30,
    4,
    (u, v) => {
      const angle = -1.58 + u * 3.16;
      const y =
        frontY +
        (sideY - frontY) * Math.sin(angle) ** 2 +
        skew * Math.sin(angle) +
        (v - 0.5) * height;
      return footSurface(foot, angle, y, 0.01);
    },
    false,
  );
  mesh(ankle, geom, col);
}
function flatUpper(ankle, foot, col, isBallet) {
  const point = (u, v) => {
    const angle = u * TAU,
      sn = Math.sin(angle),
      cs = Math.cos(angle);
    const front = Math.max(0, cs),
      heel = Math.max(0, -cs);
    const edgeY = -0.065 + (isBallet ? 0.026 : 0.032) * front + 0.039 * heel;
    const y = -0.15 + v * (edgeY + 0.15);
    const pos = footSurface(foot, angle, y, 0.01 + 0.003 * (1 - v));
    // Match the outsole at the bottom; ease into a rounded leather toe.
    const baseX = 0.162 * signedPow(sn, 0.8),
      baseZ = 0.067 + 0.225 * signedPow(cs, 0.8);
    const skirt = Math.max(0, 1 - v / 0.4) ** 2;
    pos[0] += skirt * (baseX - pos[0]);
    pos[2] += skirt * (baseZ - pos[2]) + 0.014 * front * (1 - v) ** 1.7;
    return pos;
  };
  mesh(ankle, geometryGrid(48, 14, point), col, isBallet ? 'soft' : 'gloss');
  const edge = Array.from({ length: 41 }, (_, i) => point(i / 40, 1));
  cord(ankle, edge, 0.004, pale(col, 0.14), { center: [0, -0.082, 0.04], sides: 6, steps: 48 });
  return point(0, 1);
}
function bow(ankle, center, col) {
  const p = group(ankle, ...center);
  p.rotation.x = -0.64;
  for (const s of [-1, 1]) {
    cord(
      p,
      [
        [0, 0, 0],
        [s * 0.044, 0.028, 0.002],
        [s * 0.071, 0.026, 0.003],
        [s * 0.068, 0.009, 0.004],
        [s * 0.045, 0, 0.004],
        [0, 0, 0.006],
      ],
      0.006,
      col,
      { sides: 6, steps: 11 },
    );
    cord(
      p,
      [
        [0, 0, 0.007],
        [s * 0.026, -0.018, 0.009],
        [s * 0.056, -0.038, 0.012],
      ],
      [0.006, 0.007, 0.003],
      col,
      fine,
    );
  }
  oval(p, pale(col, 0.13), [0, 0, 0.008], [0.016, 0.013, 0.009], null, 'soft', true);
}
function openShoe(ankle, s, id, col, skin) {
  const sandal = id === 'sandals',
    flat = id === 'ballet';
  sole(
    ankle,
    0.167,
    0.231,
    0.067,
    sandal ? -0.15 : -0.152,
    sandal ? '#c09971' : dark(col, 0.34),
    sandal ? '#825f4d' : '#705f5e',
  );
  const base = bareFoot(ankle, skin);
  if (sandal) {
    for (let i = 0; i < 5; i++) {
      const dx = s * (0.085 - i * 0.039),
        z = 0.242 + (4 - Math.abs(i - 1)) * 0.009;
      oval(
        ankle,
        skin,
        [dx, -0.104 + i * 0.001, z],
        [0.035 - i * 0.003, 0.025, 0.043 - i * 0.002],
        [0.13, 0, -s * 0.04],
        'soft',
        true,
      );
    }
    instepStrap(ankle, base, -0.068, -0.109, 0.031, 0.01, col);
    instepStrap(ankle, base, -0.003, -0.066, 0.032, -0.014, col);
    arcBand(ankle, base, PI - 0.96, PI + 0.96, -0.062, -0.026, col, 0.009);
    const clip = group(ankle, s * 0.128, -0.047, 0.074);
    clip.rotation.y = s * 1.2;
    patch(clip, GOLD, [0, 0, 0.006], [0.05, 0.034, 0.008], 0.007, null, 'metal');
    patch(clip, col, [0, 0, 0.012], [0.031, 0.017, 0.004], 0.003);
    return;
  }
  const rim = flatUpper(ankle, base, col, flat);
  if (flat) {
    bow(ankle, [0, rim[1] + 0.003, rim[2] + 0.006], pale(col, 0.37));
    for (const side of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 15; i++) {
        const u = i / 15,
          a = side * (u * TAU * 0.81 - 0.9);
        pts.push(footSurface(base, a, -0.028 + 0.105 * u, 0.006));
      }
      strand(ankle, pts, [0.009, 0.012, 0.009], [0.004, 0.004, 0.003], pale(col, 0.29), {
        center: [0, 0.02, -0.008],
        sides: 6,
        steps: 18,
      });
    }
  } else {
    instepStrap(ankle, base, 0.012, -0.048, 0.024, 0.003, dark(col, 0.13));
    const clip = group(ankle, s * 0.137, -0.037, 0.042);
    clip.rotation.y = s * 1.28;
    patch(clip, GOLD, [0, 0, 0], [0.05, 0.035, 0.009], 0.006, null, 'metal');
    patch(clip, col, [0, 0, 0.006], [0.031, 0.016, 0.004], 0.003);
  }
}

function slipOn(ankle, s, id, col) {
  const loafer = id === 'loafers';
  sole(
    ankle,
    0.167,
    0.235,
    0.073,
    loafer ? -0.152 : -0.148,
    loafer ? '#635454' : '#9c785b',
    loafer ? '#483d42' : '#805f4d',
  );
  const rows = [
    [-0.152, 0.158, 0.227, 0.073],
    [-0.116, 0.163, 0.231, 0.07],
    [-0.086, 0.161, 0.22, 0.067],
    [-0.056, 0.151, 0.195, 0.057],
    [-0.022, 0.14, 0.163, 0.037],
    [0.012, 0.13, 0.128, 0.005],
    [0.039, 0.119, 0.114, -0.01],
    [0.043, 0.098, 0.097, -0.011],
  ];
  shell(ankle, rows, col, loafer ? 'gloss' : 'soft');
  vampStitch(ankle, rows, loafer ? pale(col, 0.19) : CREAM, loafer ? 0.111 : 0.119);
  if (loafer) {
    arcBand(ankle, rows, -1.22, 1.22, -0.046, -0.013, dark(col, 0.23), 0.009);
    const z = frontZ(rows, 0, -0.024, 0.018);
    patch(ankle, GOLD, [0, -0.024, z], [0.095, 0.023, 0.008], 0.008, [-0.56, 0, 0], 'metal');
    patch(
      ankle,
      dark(col, 0.35),
      [0, -0.023, z + 0.007],
      [0.04, 0.009, 0.003],
      0.003,
      [-0.56, 0, 0],
    );
  } else {
    arcBand(ankle, rows, PI - 1.23, PI + 1.23, -0.073, -0.031, pale(col, 0.17), 0.007);
    bow(ankle, [0, -0.015, frontZ(rows, 0, -0.015, 0.016)], '#826044');
    const p = group(ankle, s * 0.145, -0.065, -0.002);
    p.rotation.y = s * 1.4;
    for (const z of [-0.045, 0, 0.045])
      cord(
        p,
        [
          [z - 0.008, 0.015, 0],
          [z + 0.008, -0.006, 0.005],
        ],
        0.005,
        CREAM,
        { sides: 5, steps: 4 },
      );
  }
}

export function drawShoe(ankle, side, id, color = SNEAKER, accent = '#ec813f', skin = SKIN) {
  switch (id) {
    case 'hightops':
    case 'runners':
    case 'skate':
      clothShoe(ankle, side, id, color, accent);
      break;
    case 'combat':
    case 'chelsea':
    case 'moonboots':
    case 'westernboots':
      boots(ankle, side, id, color, accent);
      break;
    case 'sandals':
    case 'maryjanes':
    case 'ballet':
      openShoe(ankle, side, id, color, skin);
      break;
    case 'loafers':
    case 'moccasins':
      slipOn(ankle, side, id, color);
      break;
    default:
      legacyShoe(ankle, side, color, accent);
  }
}
