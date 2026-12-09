import {
  THREE,
  PI,
  TAU,
  INK,
  CREAM,
  ORANGE,
  commonGeometry,
  group,
  mesh,
  oval,
  profile,
  patch,
  strand,
  cord,
  ellipseLine,
  emblem,
  geometryGrid,
  signedPow,
  splineValue,
  tint,
  dark,
  pale,
  vector,
  combine,
  disposeObject,
  FACE,
  FACE_POW,
  faceSection,
  faceZ,
  faceStroke,
} from './model-kit.js';

import { defaultLook, slots, validLook, pigment } from './catalog.js';
import { drawTop, drawSleeves } from './wardrobe-styles.js';
import { drawHairStyle, applyHairDye } from './hair-styles.js';
import { drawEye, drawBrow, drawNose, drawFreckles, drawMark } from './face-styles.js';
import { drawMustache, drawBeard } from './facial-hair.js';
import { drawWaist, drawLeg, drawShoe } from './lower-styles.js';
import { drawHeadwear, drawEyewear, drawEarrings, drawNeckwear } from './accessory-styles.js';
import { shapeBody, shapeHead } from './proportions.js';

const originalTops = new Set(['bomber', 'hoodie', 'vest', 'tech']);
const originalHair = new Set(['swoop', 'curls', 'bob', 'buns']);

function face(head, cfg) {
  // The blush is painted onto the vinyl surface, so it follows the face in
  // profile and never catches a separate rim or highlights from the stage.
  const sections = [];
  for (let i = 1; i < FACE.length; i++) {
    const a = FACE[i - 1],
      b = FACE[i],
      steps = Math.max(1, Math.ceil((b[0] - a[0]) / 0.041));
    for (let j = 0; j < steps; j++) sections.push(faceSection(a[0] + ((b[0] - a[0]) * j) / steps));
  }
  sections.push(FACE[FACE.length - 1]);
  const faceMesh = profile(head, sections, cfg.skin, { segments: 72, power: FACE_POW });
  const positions = faceMesh.geometry.attributes.position;
  const paints = new Float32Array(positions.count * 3);
  const base = new THREE.Color(cfg.skin),
    warmRGB = base.clone().convertLinearToSRGB();
  const blush = new THREE.Color().setRGB(
    Math.min(1, warmRGB.r * 1.045),
    warmRGB.g * 0.84,
    warmRGB.b * 0.89,
    THREE.SRGBColorSpace,
  );
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const dx = (Math.abs(positions.getX(i)) - 0.424) / 0.118;
    const dy = (positions.getY(i) - 0.386) / 0.075;
    const weight =
      Math.exp(-0.7 * (dx * dx + dy * dy)) * 0.66 * Math.max(0, Math.min(1, positions.getZ(i) * 4));
    color
      .copy(base)
      .lerp(blush, weight)
      .toArray(paints, i * 3);
  }
  faceMesh.geometry.setAttribute('color', new THREE.BufferAttribute(paints, 3));
  const warm = tint(cfg.skin, '#bd6855', 0.31);
  for (const s of [-1, 1]) {
    oval(head, cfg.skin, [s * 0.642, 0.48, 0.005], [0.123, 0.162, 0.097], [0.025, 0, s * -0.17]);
    oval(
      head,
      warm,
      [s * 0.678, 0.486, 0.068],
      [0.061, 0.094, 0.029],
      [0.03, s * 0.3, s * -0.14],
      'soft',
      true,
    );
  }
  const eyes = [],
    brows = [];
  for (const s of [-1, 1]) {
    const ex = s * 0.257,
      ey = 0.573;
    const eye = group(head, ex, ey, faceZ(ex, ey) + 0.006, true);
    eye.rotation.y = s * 0.29;
    eye.rotation.z = -s * 0.025;
    drawEye(eye, s, cfg.eyeStyle, cfg.eyeColor);
    eyes.push({ s, eye, x: ex, y: ey, z: eye.position.z });
    const brow = group(head, 0, 0, 0, true);
    drawBrow(brow, s, cfg.brow, pigment(cfg, 'browColor'));
    brows.push(brow);
  }
  drawFreckles(head, cfg.freckles, cfg.skin);
  drawMark(head, cfg.mark, cfg.skin);
  drawNose(head, cfg.nose, cfg.skin);
  const lip = dark(tint(cfg.skin, '#9a4d47', 0.74), 0.24);
  const smile = group(head, 0, 0, 0, true);
  faceStroke(
    smile,
    [
      [-0.154, 0.279],
      [-0.109, 0.251],
      [-0.041, 0.232],
      [0.024, 0.231],
      [0.094, 0.246],
      [0.158, 0.287],
    ],
    [0.003, 0.01, 0.0125, 0.013, 0.01, 0.0025],
    [0.003, 0.008, 0.01, 0.01, 0.007, 0.002],
    lip,
    0.016,
  );
  const mouth = group(head, 0, 0.252, faceZ(0, 0.252) + 0.028, true);
  oval(mouth, '#773d3d', [0, 0, 0], [0.111, 0.049, 0.015], [0, 0, 0.045], 'soft', true);
  oval(
    mouth,
    '#d88880',
    [0.007, -0.023, 0.009],
    [0.065, 0.017, 0.011],
    [0, 0, 0.045],
    'soft',
    true,
  );
  oval(mouth, '#fff0d7', [0, 0.024, 0.007], [0.072, 0.013, 0.008], [0, 0, 0.045], 'soft', true);
  return { eyes, brows, smile, mouth };
}

function hairCap(parent, col, style) {
  const geom = geometryGrid(52, 18, (u, v) => {
    const a = u * TAU,
      front = Math.cos(a),
      side = Math.sin(a);
    const temple = style === 'swoop' ? 0.45 : 0.28;
    const bound =
      style === 'bob'
        ? 2.16 - 1.19 * Math.pow(Math.max(0, front), 3)
        : 1.78 - 0.55 * front - temple * Math.pow(Math.max(0, front), 2) + 0.03 * Math.cos(3 * a);
    const theta = (1 - v) * bound + 0.003;
    const st = Math.sin(theta),
      y = 0.614 + 0.735 * Math.cos(theta);
    const [, skinX, skinZ, offset] = faceSection(y);
    const rx = Math.max(0.699 * st, (skinX + 0.029) * Math.min(1, st * 8));
    const rz = Math.max(0.599 * st, (skinZ + 0.027) * Math.min(1, st * 8));
    return [rx * signedPow(side, FACE_POW), y, offset + rz * signedPow(front, FACE_POW)];
  });
  mesh(parent, geom, col);
}

const HEAD_CENTER = [0, 0.65, -0.026];
function lock(parent, points, w, d, col, ridge = false, center = HEAD_CENTER) {
  strand(parent, points, w, d, col, { center, sides: 12, steps: 20 });
  if (!ridge) return;
  const r = [];
  for (let i = 1; i < points.length; i++) {
    const p = vector(points[i]),
      n = p.clone().sub(vector(center)).normalize();
    p.addScaledVector(n, splineValue(d, i / (points.length - 1)) * 0.89);
    r.push(p.toArray());
  }
  if (r.length > 2)
    strand(
      parent,
      r,
      [0.002, 0.009, 0.006, 0.001],
      [0.001, 0.004, 0.003, 0.0005],
      pale(col, 0.036),
      { center, sides: 6, steps: 15 },
    );
}

function addSwoop(parent, c) {
  const main = [
    [
      [0.2, 1.15, -0.23],
      [0.11, 1.35, -0.08],
      [-0.16, 1.408, 0.135],
      [-0.46, 1.245, 0.307],
      [-0.657, 0.933, 0.308],
      [-0.66, 0.741, 0.199],
    ],
    [
      [0.245, 1.22, -0.18],
      [0.154, 1.405, 0.043],
      [-0.092, 1.412, 0.226],
      [-0.351, 1.235, 0.425],
      [-0.53, 0.986, 0.445],
      [-0.625, 0.798, 0.336],
    ],
    [
      [0.291, 1.215, -0.093],
      [0.212, 1.398, 0.098],
      [0.042, 1.383, 0.314],
      [-0.226, 1.197, 0.484],
      [-0.405, 1.022, 0.516],
      [-0.502, 0.899, 0.443],
    ],
    [
      [0.344, 1.199, -0.018],
      [0.301, 1.356, 0.177],
      [0.18, 1.335, 0.368],
      [-0.041, 1.169, 0.526],
      [-0.196, 1.039, 0.565],
      [-0.315, 0.964, 0.533],
    ],
    [
      [0.33, 1.172, 0.059],
      [0.375, 1.256, 0.227],
      [0.3, 1.258, 0.402],
      [0.165, 1.152, 0.515],
      [0.041, 1.078, 0.558],
      [-0.018, 1.036, 0.55],
    ],
  ];
  main.forEach((pts, i) =>
    lock(
      parent,
      pts,
      [0.027, 0.151 - i * 0.007, 0.161 - i * 0.006, 0.139 - i * 0.005, 0.087, 0.004],
      [0.018, 0.069, 0.079, 0.07, 0.052, 0.003],
      i % 2 ? pale(c, 0.014) : c,
      true,
    ),
  );
  const other = [
    [
      [0.282, 1.218, -0.153],
      [0.423, 1.284, 0.014],
      [0.53, 1.178, 0.238],
      [0.591, 1.02, 0.334],
      [0.595, 0.885, 0.373],
    ],
    [
      [0.29, 1.241, -0.069],
      [0.43, 1.248, 0.139],
      [0.482, 1.129, 0.347],
      [0.471, 1.015, 0.44],
      [0.42, 0.922, 0.467],
    ],
    [
      [0.267, 1.211, 0.007],
      [0.361, 1.214, 0.212],
      [0.385, 1.133, 0.395],
      [0.343, 1.045, 0.482],
      [0.288, 0.993, 0.517],
    ],
  ];
  other.forEach((pts, i) =>
    lock(
      parent,
      pts,
      [0.041, 0.109, 0.122, 0.088, 0.003],
      [0.018, 0.057, 0.064, 0.047, 0.002],
      i === 1 ? pale(c, 0.012) : c,
      i === 0,
    ),
  );
}

function backLocks(parent, c, style) {
  for (let i = 0; i < 11; i++) {
    const a = 1.2 + (i * (TAU - 2.4)) / 10,
      sn = Math.sin(a),
      cs = Math.cos(a);
    const long = style === 'bob' ? 0.17 : 0.37;
    const end = long + (1 + Math.cos(a)) * 0.07 + 0.037 * Math.sin(i * 2);
    const pts = [
      [0.39 * sn, 0.995 + 0.19 * Math.sin(a * 0.55), -0.02 + 0.34 * cs],
      [0.57 * Math.sin(a + 0.04), 1.02, -0.026 + 0.48 * Math.cos(a + 0.04)],
      [0.674 * Math.sin(a + 0.05), 0.825, -0.034 + 0.58 * Math.cos(a + 0.05)],
      [
        (0.699 + (style === 'bob' ? 0.022 : 0)) * Math.sin(a + 0.065),
        0.574,
        -0.031 + 0.589 * Math.cos(a + 0.065),
      ],
      [
        (style === 'bob' ? 0.697 : 0.664) * Math.sin(a + 0.08),
        end + 0.075,
        -0.033 + (style === 'bob' ? 0.59 : 0.54) * Math.cos(a + 0.08),
      ],
      [
        (style === 'bob' ? 0.638 : 0.612) * Math.sin(a + 0.1),
        end,
        -0.018 + 0.52 * Math.cos(a + 0.1),
      ],
    ];
    lock(
      parent,
      pts,
      [0.025, 0.13, 0.161, 0.164, 0.098, 0.005],
      [0.025, 0.046, 0.061, 0.055, 0.042, 0.003],
      i % 3 === 0 ? pale(c, 0.012) : c,
      style === 'bob' && i % 3 === 0,
    );
  }
}

function hair(parent, style, col) {
  hairCap(parent, col, style);
  if (style === 'swoop') {
    backLocks(parent, col, style);
    addSwoop(parent, col);
    for (const s of [-1, 1]) {
      lock(
        parent,
        [
          [s * 0.535, 1.06, 0.196],
          [s * 0.61, 0.883, 0.245],
          [s * 0.639, 0.679, 0.229],
          [s * 0.625, 0.522, 0.21],
          [s * 0.605, 0.431, 0.189],
        ],
        [0.04, 0.103, 0.105, 0.068, 0.004],
        [0.023, 0.053, 0.055, 0.039, 0.002],
        dark(col, 0.07),
      );
    }
  } else if (style === 'curls') {
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * TAU,
        sn = Math.sin(a),
        cs = Math.cos(a),
        front = Math.max(0, cs);
      const y = 0.76 + 0.33 * front + 0.049 * Math.sin(i * 1.6);
      const pts = [];
      for (let j = 0; j <= 8; j++) {
        const t = j / 8,
          ang = (-0.45 + t * 1.63) * PI;
        const dx = Math.cos(ang) * (0.133 + 0.016 * Math.sin(i)),
          dy = Math.sin(ang) * 0.146;
        const rad = 0.551 + 0.071 * t + 0.022 * Math.sin(ang);
        pts.push([sn * (rad + 0.069) + dx * cs, y + dy, cs * (rad - 0.032) - dx * sn - 0.015]);
      }
      lock(
        parent,
        pts,
        [0.048, 0.079, 0.085, 0.076, 0.026],
        [0.042, 0.07, 0.078, 0.067, 0.024],
        i % 3 === 0 ? pale(col, 0.026) : col,
        false,
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU,
        pts = [];
      for (let j = 0; j <= 7; j++) {
        const q = (j / 7) * PI * 1.35;
        pts.push([
          0.321 * Math.sin(a) + 0.17 * Math.cos(q) * Math.cos(a),
          1.215 + 0.154 * Math.sin(q),
          0.277 * Math.cos(a) - 0.12 * Math.cos(q) * Math.sin(a),
        ]);
      }
      lock(
        parent,
        pts,
        [0.027, 0.097, 0.107, 0.071, 0.011],
        [0.02, 0.066, 0.078, 0.052, 0.008],
        i % 2 ? col : pale(col, 0.024),
      );
    }
  } else if (style === 'bob') {
    backLocks(parent, col, style);
    for (const s of [-1, 1]) {
      lock(
        parent,
        [
          [s * 0.036, 1.3, 0.101],
          [s * 0.21, 1.276, 0.367],
          [s * 0.415, 1.102, 0.49],
          [s * 0.563, 0.812, 0.405],
          [s * 0.633, 0.498, 0.324],
          [s * 0.614, 0.238, 0.312],
          [s * 0.548, 0.166, 0.33],
        ],
        [0.031, 0.131, 0.161, 0.153, 0.142, 0.102, 0.004],
        [0.014, 0.06, 0.06, 0.053, 0.06, 0.054, 0.003],
        pale(col, 0.012),
        true,
      );
      lock(
        parent,
        [
          [s * 0.068, 1.281, 0.112],
          [s * 0.183, 1.241, 0.4],
          [s * 0.278, 1.081, 0.528],
          [s * 0.373, 0.929, 0.536],
          [s * 0.41, 0.849, 0.494],
        ],
        [0.035, 0.116, 0.132, 0.085, 0.006],
        [0.015, 0.046, 0.055, 0.044, 0.004],
        col,
      );
    }
  } else {
    for (const s of [-1, 1]) {
      const ctr = [s * 0.522, 1.183, -0.084];
      oval(parent, col, ctr, [0.303, 0.297, 0.266], [0.16, 0, s * 0.13]);
      for (let i = 0; i < 5; i++) {
        const a = 0.14 + i * 0.55,
          pts = [];
        for (let j = 0; j <= 6; j++) {
          const t = j / 6,
            b = -1.17 + 2.93 * t;
          pts.push([
            ctr[0] + s * 0.283 * Math.sin(b) * Math.cos(a),
            ctr[1] + 0.273 * Math.cos(b),
            ctr[2] + 0.255 * Math.sin(b) * Math.sin(a),
          ]);
        }
        lock(
          parent,
          pts,
          [0.012, 0.047, 0.053, 0.048, 0.008],
          [0.01, 0.033, 0.042, 0.031, 0.006],
          i % 2 ? col : pale(col, 0.022),
          false,
          ctr,
        );
      }
      lock(
        parent,
        [
          [s * 0.075, 1.259, 0.21],
          [s * 0.245, 1.222, 0.399],
          [s * 0.402, 1.068, 0.48],
          [s * 0.514, 0.916, 0.449],
          [s * 0.522, 0.779, 0.393],
        ],
        [0.031, 0.124, 0.137, 0.081, 0.005],
        [0.019, 0.049, 0.061, 0.041, 0.003],
        col,
        true,
      );
      lock(
        parent,
        [
          [s * 0.546, 0.862, 0.239],
          [s * 0.618, 0.721, 0.273],
          [s * 0.64, 0.518, 0.253],
          [s * 0.625, 0.404, 0.202],
        ],
        [0.052, 0.086, 0.067, 0.004],
        [0.023, 0.041, 0.038, 0.002],
        col,
      );
    }
  }
}

// Fit the crown in head space, including styles made from nested or mirrored pieces.
function tuckUnderHat(hairGroup, brim) {
  hairGroup.updateWorldMatrix(true, true);
  const pieces = [],
    toRoot = hairGroup.matrixWorld.clone().invert(),
    matrix = new THREE.Matrix4(),
    inverse = new THREE.Matrix4(),
    point = new THREE.Vector3();
  hairGroup.traverse((node) => {
    if (node.isMesh) pieces.push(node);
  });
  for (const piece of pieces) {
    const original = piece.geometry,
      pos = original.attributes.position,
      heights = new Float32Array(pos.count);
    matrix.multiplyMatrices(toRoot, piece.matrixWorld);
    let min = Infinity,
      max = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = point.fromBufferAttribute(pos, i).applyMatrix4(matrix).y;
      heights[i] = y;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
    if (max <= brim) continue;
    if (min > brim) {
      piece.removeFromParent();
      if (!commonGeometry.has(original)) original.dispose();
      continue;
    }
    const geom = commonGeometry.has(original) ? original.clone() : original,
      coords = geom.attributes.position,
      indices = geom.index?.array;
    const count = indices ? indices.length : coords.count,
      kept = [];
    inverse.copy(matrix).invert();
    for (let i = 0; i < count; i += 3) {
      const a = indices ? indices[i] : i,
        b = indices ? indices[i + 1] : i + 1,
        c = indices ? indices[i + 2] : i + 2;
      if (Math.min(heights[a], heights[b], heights[c]) <= brim) kept.push(a, b, c);
    }
    for (let i = 0; i < coords.count; i++) {
      if (heights[i] <= brim) continue;
      point.fromBufferAttribute(coords, i).applyMatrix4(matrix);
      point.y = brim;
      const e = Math.hypot(point.x / 0.697, (point.z + 0.024) / 0.569);
      if (e > 1) {
        point.x /= e;
        point.z = (point.z + 0.024) / e - 0.024;
      }
      point.applyMatrix4(inverse);
      coords.setXYZ(i, point.x, point.y, point.z);
    }
    geom.setIndex(kept);
    piece.geometry = geom;
  }
}
function fitHair(parent, cfg, brim = null) {
  const g = group(parent);
  if (originalHair.has(cfg.hair)) hair(g, cfg.hair, cfg.hairColor);
  else drawHairStyle(g, cfg.hair, cfg.hairColor);
  if (cfg.dye !== 'solid') applyHairDye(g, cfg.dye, cfg.dyeColor);
  if (Number.isFinite(brim)) tuckUnderHat(g, brim);
}
function legacyTint(original, base, chosen) {
  if (!chosen || chosen === base) return original;
  const sample = new THREE.Color(original).getHSL({}),
    ref = new THREE.Color(base).getHSL({});
  const c = new THREE.Color(chosen);
  c.offsetHSL(0, (sample.s - ref.s) * 0.26, (sample.l - ref.l) * 0.85);
  return '#' + c.getHexString();
}

function headset(parent, col = '#e88a48') {
  const dye = (raw) => legacyTint(raw, '#e88a48', col);
  const band = (rx, ry, y, z) => {
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const a = (PI * i) / 18;
      pts.push([rx * Math.cos(a), y + ry * Math.sin(a), z + 0.014 * Math.sin(a)]);
    }
    return pts;
  };
  strand(
    parent,
    band(0.752, 0.865, 0.549, -0.041),
    [0.035, 0.055, 0.061, 0.055, 0.035],
    [0.061, 0.086, 0.091, 0.086, 0.061],
    INK,
    { sides: 12, steps: 42 },
  );
  strand(
    parent,
    band(0.789, 0.914, 0.549, -0.041),
    [0.024, 0.03, 0.034, 0.03, 0.024],
    [0.044, 0.065, 0.068, 0.065, 0.044],
    dye('#f19b46'),
    { sides: 12, steps: 42 },
  );
  for (const s of [-1, 1]) {
    const ear = group(parent, s * 0.696, 0.525, -0.012);
    ear.rotation.z = s * -0.057;
    oval(ear, '#292834', [s * 0.022, 0, 0], [0.095, 0.206, 0.157]);
    oval(ear, '#453e43', [s * 0.08, 0, 0], [0.083, 0.204, 0.156]);
    oval(ear, dye('#e99843'), [s * 0.121, 0, 0], [0.077, 0.184, 0.138]);
    oval(ear, dye('#f8b366'), [s * 0.169, 0.004, 0.003], [0.036, 0.151, 0.11]);
    const side = group(ear, s * 0.195, 0.01, 0.004);
    side.rotation.y = (s * PI) / 2;
    oval(side, dye('#ce792e'), [0, 0, 0], [0.078, 0.1, 0.012], null, 'soft', true);
    oval(side, dye('#f8b767'), [0, 0, 0.009], [0.071, 0.092, 0.009], null, 'soft', true);
    for (let k = -1; k <= 1; k++)
      patch(
        side,
        dye('#84522f'),
        [k * 0.025, k * 0.01, 0.018],
        [0.009, 0.041, 0.005],
        0.004,
        [0, 0, -0.24],
      );
    patch(
      ear,
      '#505064',
      [s * 0.088, 0.165, -0.03],
      [0.067, 0.129, 0.067],
      0.021,
      [0, 0, s * 0.06],
      'metal',
    );
    oval(ear, '#c5ad87', [s * 0.126, 0.178, -0.022], [0.012, 0.025, 0.025], null, 'metal', true);
  }
}
function shades(parent, col = '#444859') {
  const frame = col === '#444859' ? '#252432' : dark(col, 0.12);
  for (const s of [-1, 1]) {
    const lens = group(parent, s * 0.264, 0.573, faceZ(0.264, 0.573) + 0.062);
    lens.rotation.y = s * 0.28;
    lens.rotation.z = s * 0.035;
    patch(lens, frame, [0, 0, 0], [0.383, 0.206, 0.045], 0.064);
    patch(lens, '#534f63', [0, -0.009, 0.045], [0.342, 0.158, 0.015], 0.049, null, 'gloss');
    strand(
      lens,
      [
        [-0.117, 0.022, 0.06],
        [-0.078, 0.051, 0.06],
        [-0.043, 0.052, 0.06],
      ],
      [0.003, 0.008, 0.001],
      [0.002, 0.004, 0.001],
      '#a29da7',
    );
    cord(
      parent,
      [
        [s * 0.41, 0.607, 0.49],
        [s * 0.551, 0.617, 0.404],
        [s * 0.64, 0.596, 0.21],
        [s * 0.68, 0.536, 0.005],
      ],
      0.022,
      frame,
    );
  }
  cord(
    parent,
    [
      [-0.103, 0.603, 0.607],
      [0, 0.628, 0.626],
      [0.103, 0.603, 0.607],
    ],
    0.024,
    frame,
  );
}
function beanie(parent, knit = '#a494ce') {
  const rib = legacyTint('#8273ab', '#a494ce', knit);
  profile(
    parent,
    [
      [0.757, 0.663, 0.543, -0.025],
      [0.789, 0.711, 0.584, -0.025],
      [0.904, 0.724, 0.602, -0.024],
      [1.03, 0.676, 0.562, -0.026],
      [1.177, 0.594, 0.496, -0.022],
      [1.307, 0.456, 0.389, -0.019],
      [1.414, 0.293, 0.249, -0.032],
      [1.463, 0.118, 0.109, -0.07],
      [1.466, 0.013, 0.012, -0.088],
    ],
    knit,
    { segments: 44 },
  );
  profile(
    parent,
    [
      [0.773, 0.671, 0.548, -0.025],
      [0.789, 0.725, 0.602, -0.024],
      [0.817, 0.746, 0.612, -0.024],
      [0.964, 0.722, 0.599, -0.024],
      [0.981, 0.698, 0.568, -0.024],
    ],
    rib,
    { segments: 50 },
  );
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * TAU,
      sn = Math.sin(a),
      cs = Math.cos(a);
    cord(
      parent,
      [
        [0.728 * sn, 0.808, 0.604 * cs - 0.024],
        [0.74 * sn, 0.849, 0.611 * cs - 0.024],
        [0.722 * sn, 0.956, 0.599 * cs - 0.024],
      ],
      [0.002, 0.006, 0.002],
      pale(rib, 0.079),
      { sides: 5, steps: 5, center: [0, 0.84, -0.02] },
    );
  }
  patch(parent, CREAM, [-0.359, 0.869, 0.516], [0.108, 0.074, 0.01], 0.009, [0, -0.36, 0.02]);
  patch(parent, '#796e88', [-0.362, 0.866, 0.524], [0.044, 0.015, 0.003], 0.002, [0, -0.36, -0.25]);
}
function headwear(parent, cfg) {
  if (cfg.gear === 'headset') headset(parent, cfg.gearColor);
  else if (cfg.gear === 'beanie') beanie(parent, cfg.gearColor);
  else if (cfg.gear !== 'none') drawHeadwear(parent, cfg.gear, cfg.gearColor, cfg.hair);
}
function glasses(parent, cfg) {
  if (cfg.eyewear === 'shades') shades(parent, cfg.eyewearColor);
  else if (cfg.eyewear !== 'none') drawEyewear(parent, cfg.eyewear, cfg.eyewearColor);
}
function top(parent, cfg) {
  if (originalTops.has(cfg.outfit)) torso(parent, cfg.outfit, cfg.color);
  else drawTop(parent, cfg.outfit, cfg.color);
}

const TORSO_ROWS = [
  [-0.022, 0.304, 0.192],
  [0.003, 0.34, 0.211],
  [0.083, 0.364, 0.225],
  [0.211, 0.384, 0.238],
  [0.437, 0.402, 0.243],
  [0.617, 0.404, 0.235],
  [0.72, 0.378, 0.219],
  [0.795, 0.323, 0.199],
  [0.855, 0.202, 0.157],
  [0.861, 0.166, 0.135],
];
const TORSO_GAP = [0.4, 0.42, 0.42, 0.39, 0.32, 0.33, 0.39, 0.53, 0.7, 0.73];

function torso(parent, id, col) {
  const trim = dark(col, 0.64);
  if (id === 'bomber') {
    profile(
      parent,
      [
        [-0.011, 0.005, 0.005],
        [-0.007, 0.32, 0.202],
        [0.038, 0.332, 0.213],
        [0.226, 0.345, 0.208],
        [0.511, 0.35, 0.212],
        [0.712, 0.341, 0.204],
        [0.809, 0.254, 0.165],
        [0.848, 0.171, 0.135],
        [0.837, 0.138, 0.109],
      ],
      CREAM,
      { power: 0.89 },
    );
    profile(
      parent,
      [
        [0.804, 0.182, 0.143],
        [0.816, 0.191, 0.151],
        [0.85, 0.178, 0.14],
        [0.857, 0.151, 0.122],
      ],
      '#e5cdb0',
    );
    profile(parent, TORSO_ROWS, col, { segments: 38, gap: TORSO_GAP, power: 0.86 });
    profile(
      parent,
      [
        [0.001, 0.331, 0.204],
        [0.011, 0.351, 0.217],
        [0.055, 0.366, 0.23],
        [0.077, 0.366, 0.229],
        [0.085, 0.354, 0.219],
      ],
      trim,
      { power: 0.86, gap: [0.4, 0.4, 0.41, 0.42, 0.42] },
    );
    const collarShade = tint(col, '#332d34', 0.83);
    profile(
      parent,
      [
        [0.779, 0.333, 0.206],
        [0.8, 0.315, 0.208],
        [0.847, 0.268, 0.194],
        [0.912, 0.222, 0.178],
        [0.942, 0.203, 0.162],
        [0.935, 0.178, 0.144],
      ],
      collarShade,
      { gap: [0.67, 0.68, 0.72, 0.74, 0.76, 0.76], power: 0.92 },
    );
    profile(
      parent,
      [
        [0.904, 0.229, 0.18],
        [0.913, 0.225, 0.178],
        [0.922, 0.215, 0.172],
      ],
      tint(col, '#3c3439', 0.68),
      { gap: [0.74, 0.75, 0.76], power: 0.92 },
    );
    for (const s of [-1, 1]) {
      const outline = TORSO_ROWS.map(([y, rx, rz], i) => {
        const a = TORSO_GAP[i];
        return [
          s * (rx * signedPow(Math.sin(a), 0.86) - 0.002),
          y,
          rz * signedPow(Math.cos(a), 0.86) + 0.003,
        ];
      });
      strand(
        parent,
        outline,
        [0.012, 0.014, 0.015, 0.016, 0.012],
        [0.007, 0.009, 0.008, 0.01, 0.006],
        '#4c3b37',
        { steps: 25 },
      );
      const zip = outline.map(([x, y, z]) => [x - s * 0.002, y, z + 0.008]);
      cord(parent, zip, 0.0042, '#ebcca1', { steps: 26, sides: 6, surface: 'metal' });
      const p = group(parent, s * 0.246, 0.241, 0.195);
      p.rotation.y = s * 0.47;
      p.rotation.z = s * -0.34;
      patch(p, dark(col, 0.48), [0, 0, 0.001], [0.045, 0.196, 0.01], 0.014);
      patch(p, pale(col, 0.07), [s * 0.008, 0, 0.007], [0.022, 0.173, 0.009], 0.008);
    }
    const chest = group(parent, -0.234, 0.554, 0.216);
    chest.rotation.y = -0.4;
    emblem(chest, [0, 0, 0], 0.9);
    const name = group(parent, 0.229, 0.534, 0.213);
    name.rotation.y = 0.39;
    patch(name, trim, [0, 0, 0], [0.116, 0.038, 0.012], 0.006);
    for (let j = 0; j < 3; j++)
      patch(name, '#f6d9a2', [-0.034 + j * 0.021, 0.0005, 0.009], [0.011, 0.012, 0.004], 0.002);
    patch(
      parent,
      '#c5b1a0',
      [-0.128, 0.175, 0.227],
      [0.026, 0.058, 0.011],
      0.006,
      [0, -0.16, -0.13],
      'metal',
    );
    cord(
      parent,
      [
        [-0.32, 0.682, -0.143],
        [-0.16, 0.659, -0.224],
        [0, 0.651, -0.239],
        [0.16, 0.659, -0.224],
        [0.32, 0.682, -0.143],
      ],
      0.006,
      dark(col, 0.3),
      { out: [0, 0, -1] },
    );
    const badge = group(parent, 0, 0.48, -0.245);
    badge.rotation.y = PI;
    ellipseLine(badge, 0, 0, 0.002, 0.125, 0.054, 0.38, pale(col, 0.29), 0.0055);
    oval(badge, pale(col, 0.25), [0, 0, 0.002], [0.06, 0.06, 0.008], null, 'soft', true);
  } else if (id === 'hoodie') {
    const rows = [
      [-0.034, 0.235, 0.142],
      [-0.023, 0.344, 0.216],
      [0.026, 0.372, 0.235],
      [0.126, 0.4, 0.247],
      [0.265, 0.406, 0.25],
      [0.488, 0.411, 0.251],
      [0.641, 0.415, 0.24],
      [0.76, 0.372, 0.215],
      [0.818, 0.257, 0.177],
      [0.825, 0.155, 0.121],
    ];
    profile(parent, rows, col, { power: 0.88 });
    profile(
      parent,
      [
        [-0.028, 0.327, 0.203],
        [-0.016, 0.366, 0.229],
        [0.052, 0.377, 0.235],
        [0.068, 0.371, 0.23],
      ],
      dark(col, 0.25),
      { power: 0.86 },
    );
    const hood = group(parent, 0, 0, -0.026);
    oval(hood, dark(col, 0.24), [0, 0.744, -0.131], [0.31, 0.241, 0.185], [0.23, 0, 0]);
    profile(
      hood,
      [
        [0.696, 0.306, 0.213],
        [0.727, 0.337, 0.234],
        [0.83, 0.314, 0.225],
        [0.902, 0.263, 0.195],
        [0.929, 0.209, 0.167],
        [0.899, 0.166, 0.143],
      ],
      col,
      { gap: [0.36, 0.34, 0.37, 0.43, 0.54, 0.62] },
    );
    for (const s of [-1, 1]) {
      const x = s * 0.108;
      oval(parent, trim, [x, 0.763, 0.194], [0.018, 0.02, 0.008], null, 'metal', true);
      cord(
        parent,
        [
          [x, 0.762, 0.198],
          [s * 0.119, 0.69, 0.223],
          [s * 0.116, 0.617, 0.249],
          [s * (s > 0 ? 0.128 : 0.113), s > 0 ? 0.567 : 0.535, 0.251],
        ],
        0.009,
        CREAM,
      );
      patch(
        parent,
        '#aa96ad',
        [s * (s > 0 ? 0.128 : 0.113), s > 0 ? 0.565 : 0.534, 0.253],
        [0.015, 0.03, 0.01],
        0.005,
        null,
        'metal',
      );
    }
    patch(parent, dark(col, 0.17), [0, 0.204, 0.241], [0.419, 0.198, 0.02], 0.063);
    patch(parent, col, [0, 0.212, 0.25], [0.398, 0.177, 0.015], 0.053);
    for (const s of [-1, 1])
      cord(
        parent,
        [
          [s * 0.197, 0.256, 0.248],
          [s * 0.168, 0.232, 0.261],
          [s * 0.137, 0.191, 0.267],
        ],
        0.007,
        dark(col, 0.3),
        { steps: 7 },
      );
    emblem(parent, [-0.239, 0.573, 0.225], 0.67, -0.45);
  } else if (id === 'vest') {
    profile(
      parent,
      [
        [-0.017, 0.32, 0.201],
        [0.009, 0.355, 0.227],
        [0.229, 0.368, 0.226],
        [0.602, 0.371, 0.215],
        [0.756, 0.334, 0.206],
        [0.813, 0.197, 0.151],
        [0.86, 0.162, 0.131],
        [0.868, 0.139, 0.116],
      ],
      '#e8dfc5',
      { power: 0.9 },
    );
    const puffs = [
      [-0.005, 0.183, 0.367, 0.233],
      [0.171, 0.365, 0.395, 0.245],
      [0.354, 0.556, 0.41, 0.251],
      [0.547, 0.707, 0.405, 0.237],
    ];
    puffs.forEach(([low, high, rx, rz], i) => {
      profile(
        parent,
        [
          [low, rx - 0.029, rz - 0.021],
          [low + 0.018, rx - 0.007, rz - 0.003],
          [low + 0.053, rx + 0.006, rz + 0.006],
          [high - 0.032, rx + 0.005, rz + 0.006],
          [high - 0.006, rx - 0.01, rz - 0.004],
          [high, rx - 0.026, rz - 0.015],
        ],
        i % 2 ? col : pale(col, 0.015),
        { gap: [0.049, 0.048, 0.045, 0.045, 0.048, 0.049], power: 0.85 },
      );
    });
    profile(
      parent,
      [
        [0.695, 0.374, 0.222],
        [0.72, 0.392, 0.228],
        [0.779, 0.344, 0.207],
        [0.838, 0.224, 0.162],
        [0.863, 0.178, 0.141],
      ],
      col,
      { gap: [0.06, 0.06, 0.08, 0.17, 0.27] },
    );
    profile(
      parent,
      [
        [0.819, 0.211, 0.161],
        [0.86, 0.203, 0.157],
        [0.912, 0.179, 0.145],
        [0.919, 0.162, 0.129],
      ],
      dark(col, 0.23),
      { gap: [0.2, 0.24, 0.33, 0.38] },
    );
    cord(
      parent,
      [
        [0, 0.007, 0.236],
        [0, 0.196, 0.253],
        [0, 0.455, 0.263],
        [0, 0.659, 0.247],
        [0, 0.788, 0.198],
      ],
      0.009,
      '#59564f',
    );
    patch(parent, '#c6c2a4', [0, 0.67, 0.247], [0.022, 0.044, 0.014], 0.006, null, 'metal');
    for (const s of [-1, 1]) {
      const p = group(parent, s * 0.231, 0.244, 0.205);
      p.rotation.y = s * 0.47;
      patch(p, dark(col, 0.23), [0, 0, 0], [0.175, 0.158, 0.023], 0.023);
      patch(p, pale(col, 0.048), [0, 0.042, 0.016], [0.177, 0.07, 0.018], 0.015);
      oval(p, '#d3ccb0', [0, 0.026, 0.03], [0.012, 0.012, 0.006], null, 'metal', true);
    }
    emblem(parent, [-0.226, 0.582, 0.219], 0.72, -0.4);
  } else {
    profile(parent, TORSO_ROWS, col, { power: 0.82 });
    profile(
      parent,
      [
        [0.003, 0.331, 0.211],
        [0.013, 0.35, 0.22],
        [0.068, 0.361, 0.227],
        [0.075, 0.353, 0.218],
      ],
      INK,
      { power: 0.83 },
    );
    profile(
      parent,
      [
        [0.794, 0.272, 0.183],
        [0.825, 0.242, 0.178],
        [0.914, 0.196, 0.163],
        [0.929, 0.174, 0.141],
        [0.908, 0.154, 0.121],
      ],
      dark(col, 0.38),
      { gap: [0.08, 0.08, 0.11, 0.17, 0.2] },
    );
    const slash = [
      [-0.112, 0.041, 0.218],
      [-0.097, 0.211, 0.248],
      [-0.054, 0.406, 0.252],
      [0.01, 0.604, 0.245],
      [0.079, 0.753, 0.211],
      [0.108, 0.866, 0.157],
    ];
    cord(parent, slash, 0.012, '#343443');
    cord(
      parent,
      slash.map(([x, y, z]) => [x + 0.005, y, z + 0.009]),
      0.0046,
      '#c3dccf',
      { sides: 6 },
    );
    for (const s of [-1, 1]) {
      const p = group(parent, s * 0.242, 0.242, 0.197);
      p.rotation.y = s * 0.43;
      p.rotation.z = -s * 0.2;
      patch(p, dark(col, 0.46), [0, 0, 0], [0.125, 0.169, 0.011], 0.027);
      patch(p, '#a5c9bf', [0, 0.05, 0.01], [0.083, 0.012, 0.004], 0.004);
    }
    patch(
      parent,
      '#b6dace',
      [-0.202, 0.588, 0.226],
      [0.112, 0.022, 0.009],
      0.005,
      [0, -0.36, 0.12],
    );
    patch(
      parent,
      '#b6dace',
      [-0.183, 0.555, 0.234],
      [0.073, 0.014, 0.008],
      0.004,
      [0, -0.33, 0.12],
    );
    cord(
      parent,
      [
        [-0.322, 0.611, -0.175],
        [-0.142, 0.656, -0.231],
        [0, 0.685, -0.225],
        [0.147, 0.651, -0.231],
        [0.322, 0.61, -0.174],
      ],
      0.01,
      '#9dbdb6',
      { out: [0, 0, -1] },
    );
  }
}

function sleeve(upper, lower, s, id, col) {
  const isVest = id === 'vest',
    tech = id === 'tech',
    hoodie = id === 'hoodie';
  const main = isVest ? '#e9dec4' : col,
    cuff = isVest ? '#cdc3ae' : tech ? '#353545' : dark(col, hoodie ? 0.26 : 0.6);
  const volume = isVest ? 0.91 : hoodie ? 1.055 : 1;
  const rows = [
    [-0.433, 0.004, 0.005],
    [-0.42, 0.055, 0.059],
    [-0.397, 0.101, 0.108],
    [-0.363, 0.121, 0.128],
    [-0.327, 0.133, 0.14],
    [-0.223, 0.146, 0.147],
    [-0.106, 0.157, 0.163],
    [-0.028, 0.157, 0.156],
    [0.029, 0.138, 0.136],
    [0.077, 0.103, 0.105],
    [0.099, 0.052, 0.055],
    [0.102, 0.002, 0.003],
  ];
  profile(
    upper,
    rows.map(([y, x, z]) => [y, x * volume, z * volume]),
    main,
    { segments: 24 },
  );
  profile(
    lower,
    [
      [-0.338, 0.09, 0.091],
      [-0.311, 0.107, 0.106],
      [-0.24, 0.121, 0.119],
      [-0.1, 0.133, 0.135],
      [-0.02, 0.136, 0.14],
      [0.025, 0.129, 0.133],
      [0.065, 0.108, 0.108],
      [0.083, 0.035, 0.037],
    ],
    main,
    { segments: 24 },
  );
  profile(
    lower,
    [
      [-0.34, 0.087, 0.089],
      [-0.332, 0.113, 0.111],
      [-0.307, 0.119, 0.115],
      [-0.261, 0.117, 0.114],
      [-0.25, 0.11, 0.11],
    ],
    cuff,
    { segments: 24 },
  );
  if (id === 'bomber') {
    profile(
      lower,
      [
        [-0.236, 0.119, 0.119],
        [-0.224, 0.124, 0.122],
        [-0.204, 0.125, 0.126],
        [-0.198, 0.124, 0.124],
      ],
      pale(col, 0.45),
      { segments: 22 },
    );
    if (s < 0) {
      const p = group(upper, s * 0.147, -0.135, 0.016);
      p.rotation.y = (s * PI) / 2;
      patch(p, INK, [0, 0, 0], [0.121, 0.105, 0.009], 0.018);
      patch(p, '#e9d6b3', [0, 0.023, 0.009], [0.083, 0.019, 0.003], 0.003);
      patch(p, '#b97e55', [0, -0.006, 0.009], [0.082, 0.016, 0.003], 0.003);
    } else {
      const pocket = group(upper, s * 0.134, -0.138, 0.004);
      pocket.rotation.y = (s * PI) / 2;
      patch(pocket, dark(col, 0.12), [0, 0, 0], [0.104, 0.14, 0.024], 0.018);
      patch(pocket, '#765238', [-0.013, 0, 0.016], [0.011, 0.093, 0.007], 0.004);
    }
  } else if (tech) {
    const p = group(upper, s * 0.135, -0.076, 0.005);
    p.rotation.y = (s * PI) / 2;
    p.rotation.z = s * 0.067;
    patch(p, dark(col, 0.48), [0, 0, 0], [0.171, 0.124, 0.022], 0.045);
    for (let k = 0; k < 2; k++)
      patch(p, '#bbd9cc', [0, 0.021 - k * 0.035, 0.016], [0.073 + k * 0.033, 0.01, 0.005], 0.003);
    profile(
      lower,
      [
        [-0.23, 0.123, 0.12],
        [-0.222, 0.126, 0.122],
        [-0.193, 0.128, 0.126],
      ],
      '#a5c8bd',
      { segments: 22 },
    );
  } else if (isVest) {
    for (const y of [-0.181, -0.146]) {
      profile(
        lower,
        [
          [y, 0.132, 0.132],
          [y + 0.012, 0.132, 0.134],
        ],
        '#c2bba7',
        { segments: 20 },
      );
    }
  }
}

function hand(wrist, s, skin) {
  oval(wrist, skin, [0, -0.078, 0.014], [0.102, 0.125, 0.08], [0.03, 0, -s * 0.045]);
  const fingers = group(wrist, 0, -0.112, 0.011, true);
  const lengths = [0.082, 0.106, 0.11, 0.086];
  for (let i = 0; i < 4; i++) {
    const x = s * (-0.069 + i * 0.047),
      l = lengths[i];
    oval(
      fingers,
      skin,
      [x, -l * 0.54, 0.004 + Math.sin(i * 0.8) * 0.009],
      [0.031, l, 0.047],
      [0.11, 0, s * (i - 1.5) * 0.046],
      'soft',
      true,
    );
  }
  const thumb = group(wrist, -s * 0.061, -0.026, 0.043, true);
  oval(
    thumb,
    skin,
    [-s * 0.029, -0.065, 0.032],
    [0.047, 0.087, 0.047],
    [-0.22, 0, -s * 0.22],
    'soft',
    true,
  );
  return { fingers, thumb };
}

// GeoAIssr: a ball inside each knee. A leg is two open tubes, and a knee bent as far as a
// squat turns their ends towards the viewer. The ball reaches just past both rims, so no
// end is ever seen open. `layers` is 2 where a garment covers the knee of a bare leg.
function kneeBall(upper, knee, layers = 1) {
  const tubes = (part) => part.children.filter((child) => child.isMesh).slice(0, layers);
  const point = new THREE.Vector3(),
    centre = new THREE.Vector3();
  const rim = (tube, top, pivot) => {
    const at = tube.geometry.getAttribute('position');
    let end = top ? -Infinity : Infinity,
      far = 0;
    for (let i = 0; i < at.count; i++)
      end = top ? Math.max(end, at.getY(i)) : Math.min(end, at.getY(i));
    for (let i = 0; i < at.count; i++) {
      if (Math.abs(at.getY(i) - end) < 1e-6)
        far = Math.max(far, point.fromBufferAttribute(at, i).distanceTo(pivot));
    }
    return far;
  };
  const thighs = tubes(upper),
    shins = tubes(knee);
  thighs.forEach((thigh, i) => {
    const shin = shins[i];
    if (!shin) return;
    const r = 1.02 * Math.max(rim(thigh, false, knee.position), rim(shin, true, centre));
    oval(knee, thigh.userData.paint, [0, 0, 0], [r, r, r], null, thigh.userData.surface);
  });
}

// GeoAIssr: a boxing glove over each hand. It stays hidden until the stage animator shows it.
function boxingGlove(parent, s, col = '#d9433c') {
  oval(parent, col, [0, -0.118, 0.024], [0.152, 0.168, 0.138], [0.1, 0, 0], 'gloss');
  oval(parent, col, [0, -0.196, 0.046], [0.134, 0.104, 0.122], null, 'gloss');
  oval(
    parent,
    dark(col, 0.1),
    [-s * 0.128, -0.098, 0.064],
    [0.06, 0.092, 0.064],
    [-0.15, 0, -s * 0.3],
    'gloss',
    true,
  );
  profile(
    parent,
    [
      [-0.02, 0.108, 0.104],
      [0.012, 0.122, 0.118],
      [0.064, 0.122, 0.118],
      [0.086, 0.108, 0.104],
    ],
    CREAM,
    { segments: 22 },
  );
  profile(
    parent,
    [
      [0.018, 0.125, 0.121],
      [0.03, 0.127, 0.123],
      [0.042, 0.125, 0.121],
    ],
    dark(col, 0.15),
    { segments: 22 },
  );
  parent.visible = false;
}

const smooth = (n) => {
  n = Math.max(0, Math.min(1, n));
  return n * n * (3 - 2 * n);
};
const approach = (a, b, k) => a + (b - a) * k;

function rigArm(parent, s, cfg, articulated) {
  const upper = group(parent, s * 0.37, 0.725, 0, articulated);
  const lower = group(upper, 0, -0.351, 0, articulated);
  if (originalTops.has(cfg.outfit)) sleeve(upper, lower, s, cfg.outfit, cfg.color);
  else drawSleeves(upper, lower, s, cfg.outfit, cfg.color, cfg.skin, !articulated);
  upper.rotation.set(s < 0 ? -0.08 : -0.08, 0, s * 0.165, 'ZXY');
  lower.rotation.set(s < 0 ? -0.18 : -0.25, 0, 0, 'ZXY');
  if (!articulated) return null;
  const wrist = group(lower, 0, -0.311, 0.002, true);
  const { fingers, thumb } = hand(wrist, s, cfg.skin);
  const glove = group(wrist, 0, 0, 0, true);
  boxingGlove(glove, s);
  return { s, upper, lower, wrist, fingers, thumb, glove };
}

export function createAvatar(config = {}, decorateHead) {
  const cfg = validLook(config);
  const root = group(null),
    movement = group(root, 0, 0, 0, true);
  root.name = 'Orbit avatar';
  const chest = group(movement, 0, 0.916, 0, true);
  top(chest, cfg);
  drawNeckwear(chest, cfg.neckwear, cfg.neckColor);
  profile(
    chest,
    [
      [0.707, 0.135, 0.122, 0.002],
      [0.753, 0.15, 0.127, 0.004],
      [0.891, 0.156, 0.135, 0.009],
      [1.027, 0.164, 0.146, 0.022],
      [1.085, 0.147, 0.134, 0.016],
    ],
    cfg.skin,
    { segments: 28 },
  );
  const head = group(chest, 0, 0.991, 0.017, true);
  const { eyes, brows, smile, mouth } = face(head, cfg);
  drawMustache(head, cfg.mustache, pigment(cfg, 'mustacheColor'));
  drawBeard(head, cfg.beard, pigment(cfg, 'beardColor'), cfg.skin);
  fitHair(head, cfg, slots.gear.items.find((i) => i.id === cfg.gear)?.brim);
  headwear(head, cfg);
  glasses(head, cfg);
  drawEarrings(head, cfg.earrings, cfg.earringColor);
  const performanceShades = cfg.eyewear === 'none' ? group(head, 0, 0, 0, true) : null;
  if (performanceShades) shades(performanceShades);
  const arms = [-1, 1].map((s) => rigArm(chest, s, cfg, true));

  const pelvis = group(movement, 0, 0.836, 0, true);
  drawWaist(pelvis, cfg.bottom, cfg.bottomColor, cfg.skin);
  // GeoAIssr: the hanging part of a skirt, for the stage animator to drape.
  const skirt = pelvis.children.find((child) => child.userData.skirt) ?? null;
  const legs = [-1, 1].map((s) => {
    const upper = group(pelvis, s * 0.181, 0, 0, true);
    const knee = group(upper, 0, -0.351, 0, true);
    const ankle = group(knee, 0, -0.287, 0, true);
    drawLeg(upper, knee, s, cfg.bottom, cfg.bottomColor, cfg.skin);
    kneeBall(upper, knee, cfg.bottom === 'bloomers' ? 2 : 1);
    drawShoe(ankle, s, cfg.shoe, cfg.shoeColor, cfg.color, cfg.skin);
    return { s, upper, knee, ankle };
  });
  decorateHead?.(head, faceZ);
  combine(root);
  shapeHead(head, cfg.faceShape);
  shapeBody(movement, head, cfg.build);
  return bindAvatar(root, {
    movement,
    chest,
    head,
    eyes,
    brows,
    smile,
    mouth,
    performanceShades,
    arms,
    pelvis,
    skirt,
    legs,
  });
}

export function bindAvatar(root, bindings) {
  const {
    movement,
    chest,
    head,
    eyes,
    brows,
    smile,
    mouth,
    performanceShades,
    arms,
    pelvis,
    legs,
  } = bindings;
  let lastT = null,
    gazeH = 0,
    gazeV = 0,
    expression = 0;
  const update = (t, state = {}) => {
    const { gesture = null, progress = 0, gazeX = 0, gazeY = 0 } = state;
    const p = Math.max(0, Math.min(1, progress));
    const blend = gesture === 'spin' ? 1 : gesture ? smooth(p / 0.15) * smooth((1 - p) / 0.19) : 0;
    const { spinWindup = 0, spinDrive = 0 } = state;
    const k =
      lastT === null || Math.abs(t - lastT) > 0.35 ? 1 : 1 - Math.exp(-Math.max(0, t - lastT) * 29);
    lastT = t;
    const breath = Math.sin(t * 1.74 + 0.52),
      sway = Math.sin(t * 0.88),
      nod = Math.sin(t * 1.14 + 0.16);
    gazeH = approach(gazeH, THREE.MathUtils.clamp(gazeX, -1, 1), k * 0.7);
    gazeV = approach(gazeV, THREE.MathUtils.clamp(gazeY, -1, 1), k * 0.7);
    const wave = Math.sin(p * PI * 8),
      bounce = Math.sin(p * PI * 6);
    let rise = 0,
      bodyLean = 0,
      bodyPitch = 0,
      bodyYaw = 0,
      headRoll = 0,
      headYaw = 0,
      headPitch = 0;
    let happy = 0,
      squint = 0,
      raised = 0;
    switch (gesture) {
      case 'spin':
        rise = -0.096 * spinWindup + 0.038 * spinDrive;
        bodyPitch = 0.13 * spinWindup - 0.035 * spinDrive;
        bodyYaw = -0.48 * spinWindup + 0.15 * spinDrive;
        bodyLean = 0.055 * spinWindup - 0.06 * spinDrive;
        headYaw = 0.2 * spinWindup + 0.24 * spinDrive;
        headRoll = -0.045 * spinDrive;
        break;
      case 'gg':
        headPitch = 0.05 - 0.098 * bounce;
        bodyPitch = -0.031;
        headRoll = -0.05;
        happy = 0.16;
        raised = 0.013;
        break;
      case 'laugh':
        bodyPitch = 0.08 + bounce * 0.077;
        headPitch = -0.107 + bounce * 0.043;
        headRoll = 0.067;
        rise = 0.027 * (1 + bounce);
        happy = 0.91;
        squint = 0.7;
        break;
      case 'cheer':
        rise = 0.235 * Math.abs(Math.sin(p * PI * 2.45));
        bodyLean = 0.029 * Math.sin(p * PI * 5);
        headPitch = -0.105;
        happy = 0.79;
        squint = 0.13;
        raised = 0.02;
        break;
      case 'wave':
        bodyLean = 0.056;
        bodyYaw = -0.081;
        headRoll = -0.082;
        headYaw = 0.072;
        happy = 0.2;
        raised = 0.014;
        break;
      case 'think':
        bodyLean = -0.037;
        headRoll = 0.103;
        headYaw = -0.12;
        headPitch = -0.046;
        raised = 0.018;
        break;
      case 'joy':
        rise = 0.051 * Math.abs(bounce);
        headRoll = -0.078 + 0.06 * bounce;
        bodyLean = -0.047 + 0.031 * bounce;
        headPitch = -0.063;
        happy = 1;
        squint = 0.87;
        break;
      case 'cool':
        bodyLean = -0.06;
        bodyYaw = 0.153;
        headYaw = -0.105;
        headRoll = 0.089;
        headPitch = 0.056 + 0.071 * bounce;
        raised = 0.01;
        break;
    }
    movement.position.y = approach(movement.position.y, rise * blend, k);
    chest.position.x = approach(chest.position.x, 0.009 * sway, k);
    chest.position.y = approach(chest.position.y, 0.916 + 0.006 * breath, k);
    chest.rotation.set(
      approach(chest.rotation.x, 0.004 * breath + bodyPitch * blend, k),
      approach(chest.rotation.y, -0.027 + 0.023 * nod + bodyYaw * blend, k),
      approach(chest.rotation.z, -0.013 + 0.01 * sway + bodyLean * blend, k),
    );
    chest.scale.y = 1 + 0.0045 * breath;
    head.rotation.set(
      approach(head.rotation.x, 0.009 * breath - 0.1 * gazeV + headPitch * blend, k),
      approach(head.rotation.y, 0.047 + 0.024 * nod + 0.24 * gazeH + headYaw * blend, k),
      approach(head.rotation.z, 0.027 + 0.012 * Math.sin(t * 0.79 + 0.32) + headRoll * blend, k),
    );
    const eyelid = (x, center, width) => Math.exp(-Math.pow((x - center) / width, 2));
    const tick = (t + 1.22) % 8.67;
    const blink = Math.max(
      eyelid(tick, 2.29, 0.074),
      eyelid(tick, 6.25, 0.079),
      eyelid(tick, 6.55, 0.064),
    );
    const gazeDrift =
      0.013 * Math.tanh(Math.sin(t * 0.94 + 0.69) * 4.8) + 0.008 * Math.sin(t * 0.55);
    const lookUp =
      0.005 * Math.tanh(Math.sin(t * 0.76 + 0.26) * 4.8) +
      0.011 * gazeV +
      (gesture === 'think' ? 0.031 * blend : 0);
    for (let i = 0; i < eyes.length; i++) {
      const { s, eye, x, y, z } = eyes[i];
      const glance = gazeDrift + 0.021 * gazeH + (gesture === 'think' ? -0.027 * blend : 0);
      eye.position.set(x + glance, y + lookUp, z - s * 0.22 * glance);
      const eyeHeight = Math.max(0.055, (1 - 0.94 * blink) * (1 - squint * blend));
      eye.scale.y = approach(eye.scale.y, eyeHeight, k);
      brows[i].position.y = approach(
        brows[i].position.y,
        raised * blend + (gesture === 'think' && s > 0 ? -0.034 * blend : 0),
        k,
      );
    }
    expression = approach(expression, happy * blend, k);
    mouth.visible = expression > 0.23;
    mouth.scale.set(0.72 + 0.35 * expression, Math.max(0.04, expression), 1);
    smile.visible = expression < 0.44;
    if (performanceShades) {
      performanceShades.visible = gesture === 'cool' && blend > 0.06;
      performanceShades.position.y = (1 - blend) * 0.17;
      performanceShades.position.z = (1 - blend) * 0.1;
      performanceShades.scale.setScalar(0.86 + 0.14 * blend);
    }

    for (const arm of arms) {
      const { s, upper, lower, wrist, fingers, thumb } = arm;
      const handOnHip = s > 0;
      let ax = (handOnHip ? -0.091 : -0.068) + 0.018 * Math.sin(1.28 * t + s);
      let ay = handOnHip ? -1.07 : 0.035,
        az = handOnHip ? 0.778 + 0.01 * breath : -0.179 - 0.018 * breath;
      let ex = handOnHip ? -1.27 : -0.205,
        ez = handOnHip ? 0 : -0.029,
        ey = 0;
      let wx = handOnHip ? 0.08 : -0.036,
        wy = handOnHip ? 0.18 : -0.105,
        wz = handOnHip ? -0.13 : 0.05;
      let fist = handOnHip ? 0.19 : 0.14,
        thumbAngle = 0;
      const target = (a, b) => a + (b - a) * blend;
      switch (gesture) {
        case 'spin':
          // Open the arms to wind up, then draw them across the chest for the pivot.
          ax -= 0.35 * spinWindup + 0.51 * spinDrive;
          ay += s * (0.55 * spinWindup + 0.85 * spinDrive);
          az += s * (1.12 * spinWindup + 0.16 * spinDrive);
          ex -= 0.15 * spinWindup + 1.08 * spinDrive;
          wy += s * 0.3 * spinDrive;
          fist += 0.28 * spinDrive;
          break;
        case 'gg':
          ax = target(ax, -0.27);
          ay = target(ay, -s * 0.114);
          az = target(az, s * 0.374);
          ex = target(ex, -2.011);
          ez = target(ez, 0);
          wy = target(wy, s * 0.38);
          wz = target(wz, -s * 0.05);
          fist = target(fist, 0.87);
          thumbAngle = target(0, -0.82);
          break;
        case 'laugh':
          ax = target(ax, -0.249);
          ay = target(ay, -s * 0.92);
          az = target(az, s * (0.434 + 0.028 * bounce));
          ex = target(ex, -1.841);
          ez = target(ez, 0);
          wy = target(wy, s * 0.35);
          break;
        case 'cheer':
          ax = target(ax, -0.13);
          ay = target(ay, -s * 0.03);
          az = target(az, s * (2.26 + 0.14 * bounce));
          ex = target(ex, -0.28);
          ez = target(ez, s * 0.39);
          wz = target(wz, s * 0.1 * bounce);
          fist = target(fist, 0.2);
          break;
        case 'wave':
          if (s > 0) {
            ax = target(ax, -0.18);
            ay = target(ay, -0.03);
            az = target(az, 1.99 + 0.055 * wave);
            ex = target(ex, -0.32);
            ez = target(ez, 0.8 + 0.2 * wave);
            wy = target(wy, 0.05);
            wx = target(wx, -0.1);
            wz = target(wz, 0.23 * wave);
            fist = target(fist, 0);
          } else {
            az = target(az, -0.2);
            ex = target(ex, -0.29);
          }
          break;
        case 'think':
          if (s > 0) {
            ax = target(ax, -1.298);
            ay = target(ay, 1.527);
            az = target(az, 2.363);
            ex = target(ex, -1.445);
            ez = target(ez, 0);
            wy = target(wy, 0.16);
            wx = target(wx, 0.18);
            fist = target(fist, 0.49);
          } else {
            ax = target(ax, -0.43);
            ay = target(ay, 1.371);
            az = target(az, 0.521);
            ex = target(ex, -1.263);
            ez = target(ez, 0);
            wy = target(wy, -0.15);
          }
          break;
        case 'joy':
          ax = target(ax, -0.786 + 0.035 * bounce);
          ay = target(ay, s * 1.72);
          az = target(az, s * 2.587);
          ex = target(ex, -0.793);
          ez = target(ez, 0);
          wy = target(wy, s * 0.4);
          wx = target(wx, -0.08);
          fist = target(fist, 0.32);
          break;
        case 'cool':
          if (s < 0) {
            ax = target(ax, -0.51);
            ay = target(ay, -1.366);
            az = target(az, -2.247);
            ex = target(ex, -1.067);
            ez = target(ez, 0);
            wx = target(wx, 0.11);
            wy = target(wy, -0.2);
            fist = target(fist, 0.36);
          } else {
            ax = target(ax, -0.415);
            ay = target(ay, -1.25);
            az = target(az, -0.358);
            ex = target(ex, -1.112);
            ez = target(ez, 0);
            wy = target(wy, 0.24);
          }
          break;
      }
      upper.rotation.set(
        approach(upper.rotation.x, ax, k),
        approach(upper.rotation.y, ay, k),
        approach(upper.rotation.z, az, k),
        'ZXY',
      );
      lower.rotation.set(
        approach(lower.rotation.x, ex, k),
        approach(lower.rotation.y, ey, k),
        approach(lower.rotation.z, ez, k),
        'ZXY',
      );
      wrist.rotation.set(
        approach(wrist.rotation.x, wx, k),
        approach(wrist.rotation.y, wy, k),
        approach(wrist.rotation.z, wz, k),
        'ZXY',
      );
      fingers.scale.y = approach(fingers.scale.y, 1 - fist * 0.57, k);
      fingers.rotation.x = approach(fingers.rotation.x, -fist * 0.66, k);
      thumb.rotation.x = approach(thumb.rotation.x, thumbAngle, k);
    }
    pelvis.rotation.y =
      0.009 * nod + (gesture === 'spin' ? -0.17 * spinWindup + 0.08 * spinDrive : 0);
    for (const { s, upper, knee, ankle } of legs) {
      let legX = s < 0 ? -0.055 : 0.024,
        legZ = s * 0.058,
        kneeX = s < 0 ? 0.082 : -0.029,
        footX = s < 0 ? -0.024 : 0;
      if (gesture === 'spin') {
        // Push off the bent knees and lift one foot while the other carries the turn.
        legX -= 0.39 * spinWindup + (s < 0 ? 0.48 : 0.035) * spinDrive;
        kneeX += 0.77 * spinWindup + (s < 0 ? 0.95 : 0.12) * spinDrive;
        footX -= 0.34 * spinWindup + 0.18 * spinDrive;
        legZ += s * (0.12 * spinWindup - 0.055 * spinDrive);
      } else if (gesture === 'cheer') {
        const kick = Math.abs(Math.sin(p * PI * 2.45)) * blend;
        legX -= kick * (s > 0 ? 0.29 : 0.12);
        kneeX += kick * (s > 0 ? 0.71 : 0.49);
        legZ += s * kick * 0.1;
        footX -= kick * 0.2;
      } else if (gesture === 'joy' && s < 0) {
        legX -= 0.2 * blend;
        kneeX += 0.51 * blend;
        footX -= 0.12 * blend;
      }
      upper.rotation.set(
        approach(upper.rotation.x, legX, k),
        s * 0.023,
        approach(upper.rotation.z, legZ, k),
      );
      knee.rotation.x = approach(knee.rotation.x, kneeX, k);
      ankle.rotation.set(approach(ankle.rotation.x, footX, k), s * 0.105, -legZ * 0.78);
    }
  };
  update(0);
  return { root, bindings, update, dispose: () => disposeObject(root) };
}

// Catalog and saved portraits share the same meshes as the live character.
export function createItem(kind, id, color, appearance = {}) {
  if (kind === 'outfits' || kind === 'clothing') kind = 'outfit';
  if (kind === 'hairstyle') kind = 'hair';
  if (kind === 'accessory') kind = 'gear';
  if (kind === 'gear' && id === 'shades') kind = 'eyewear';
  const slot = slots[kind];
  const values = { ...defaultLook, ...appearance, [kind]: id };
  if (slot?.colorField && color) values[slot.colorField] = color;
  const cfg = validLook(values),
    model = group(null);
  let headShape = null;
  if (kind === 'build') {
    const rig = createAvatar(cfg);
    rig.update(2.05, {});
    rig.root.userData.dispose = rig.dispose;
    return rig.root;
  }
  if (kind === 'outfit') {
    top(model, cfg);
    for (const s of [-1, 1]) rigArm(model, s, cfg, false);
  } else if (kind === 'bottom') {
    drawWaist(model, id, cfg.bottomColor, cfg.skin);
    for (const s of [-1, 1]) {
      const upper = group(model, s * 0.181, 0, 0),
        knee = group(upper, 0, -0.351, 0);
      upper.rotation.z = s * 0.04;
      drawLeg(upper, knee, s, id, cfg.bottomColor, cfg.skin);
    }
  } else if (kind === 'shoe') {
    for (const s of [-1, 1]) {
      const foot = group(model, s * 0.2, 0, s * 0.075);
      foot.rotation.y = s * 0.12;
      drawShoe(foot, s, id, cfg.shoeColor, cfg.color, cfg.skin);
    }
  } else if (kind === 'gear') headwear(model, cfg);
  else if (kind === 'eyewear') glasses(model, cfg);
  else if (kind === 'earrings') {
    drawEarrings(model, id, cfg.earringColor);
    for (const ear of model.children) ear.position.x *= 0.2;
  } else if (kind === 'neckwear') drawNeckwear(model, id, cfg.neckColor);
  else {
    const { mouth } = face(model, cfg);
    mouth.visible = false;
    if (kind === 'hair' || kind === 'dye') fitHair(model, cfg);
    if (kind === 'mustache') drawMustache(model, id, pigment(cfg, 'mustacheColor'));
    if (kind === 'beard') drawBeard(model, id, pigment(cfg, 'beardColor'), cfg.skin);
    if (kind === 'faceShape') headShape = id;
  }
  combine(model);
  if (headShape) shapeHead(model, headShape);
  model.name = kind + ' ' + id;
  model.userData.dispose = () => disposeObject(model);
  return model;
}
