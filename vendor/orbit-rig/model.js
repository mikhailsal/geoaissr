import {
  THREE,
  group,
  oval,
  profile,
  tint,
  dark,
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
import {
  drawClassicHair,
  drawClassicTop,
  drawClassicSleeve,
  drawHeadset,
  drawShades,
  drawBeanie,
} from '../../web/src/lib/orbit/rig/classic/index.ts';
import {
  drawHand,
  drawBoxingGlove,
  drawKneeBall,
  tuckUnderHat,
} from '../../web/src/lib/orbit/rig/body/index.ts';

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

function fitHair(parent, cfg, brim = null) {
  const g = group(parent);
  if (originalHair.has(cfg.hair)) drawClassicHair(g, cfg.hair, cfg.hairColor);
  else drawHairStyle(g, cfg.hair, cfg.hairColor);
  if (cfg.dye !== 'solid') applyHairDye(g, cfg.dye, cfg.dyeColor);
  if (Number.isFinite(brim)) tuckUnderHat(g, brim);
}
function headwear(parent, cfg) {
  if (cfg.gear === 'headset') drawHeadset(parent, cfg.gearColor);
  else if (cfg.gear === 'beanie') drawBeanie(parent, cfg.gearColor);
  else if (cfg.gear !== 'none') drawHeadwear(parent, cfg.gear, cfg.gearColor, cfg.hair);
}
function glasses(parent, cfg) {
  if (cfg.eyewear === 'shades') drawShades(parent, cfg.eyewearColor);
  else if (cfg.eyewear !== 'none') drawEyewear(parent, cfg.eyewear, cfg.eyewearColor);
}
function top(parent, cfg) {
  if (originalTops.has(cfg.outfit)) drawClassicTop(parent, cfg.outfit, cfg.color);
  else drawTop(parent, cfg.outfit, cfg.color);
}

function rigArm(parent, s, cfg, articulated) {
  const upper = group(parent, s * 0.37, 0.725, 0, articulated);
  const lower = group(upper, 0, -0.351, 0, articulated);
  if (originalTops.has(cfg.outfit)) drawClassicSleeve(upper, lower, s, cfg.outfit, cfg.color);
  else drawSleeves(upper, lower, s, cfg.outfit, cfg.color, cfg.skin, !articulated);
  upper.rotation.set(s < 0 ? -0.08 : -0.08, 0, s * 0.165, 'ZXY');
  lower.rotation.set(s < 0 ? -0.18 : -0.25, 0, 0, 'ZXY');
  if (!articulated) return null;
  const wrist = group(lower, 0, -0.311, 0.002, true);
  const { fingers, thumb } = drawHand(wrist, s, cfg.skin);
  const glove = group(wrist, 0, 0, 0, true);
  drawBoxingGlove(glove, s);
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
  if (performanceShades) drawShades(performanceShades);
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
    drawKneeBall(upper, knee, cfg.bottom === 'bloomers' ? 2 : 1);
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

// The pose a new character stands in until the stage animator takes over.
function restPose(bindings) {
  const { movement, chest, head, eyes, brows, smile, mouth, performanceShades, arms, pelvis, legs } =
    bindings;
  const breath = Math.sin(0.52),
    nod = Math.sin(0.16);
  movement.position.y = 0;
  chest.position.x = 0;
  chest.position.y = 0.916 + 0.006 * breath;
  chest.rotation.set(0.004 * breath, -0.027 + 0.023 * nod, -0.013);
  chest.scale.y = 1 + 0.0045 * breath;
  head.rotation.set(0.009 * breath, 0.047 + 0.024 * nod, 0.027 + 0.012 * Math.sin(0.32));
  const glance = 0.013 * Math.tanh(Math.sin(0.69) * 4.8),
    lookUp = 0.005 * Math.tanh(Math.sin(0.26) * 4.8);
  eyes.forEach(({ s, eye, x, y, z }, i) => {
    eye.position.set(x + glance, y + lookUp, z - s * 0.22 * glance);
    eye.scale.y = 1;
    brows[i].position.y = 0;
  });
  mouth.visible = false;
  mouth.scale.set(0.72, 0.04, 1);
  smile.visible = true;
  if (performanceShades) {
    performanceShades.visible = false;
    performanceShades.position.y = 0.17;
    performanceShades.position.z = 0.1;
    performanceShades.scale.setScalar(0.86);
  }
  for (const { s, upper, lower, wrist, fingers, thumb } of arms) {
    const onHip = s > 0,
      fist = onHip ? 0.19 : 0.14;
    upper.rotation.set(
      (onHip ? -0.091 : -0.068) + 0.018 * Math.sin(s),
      onHip ? -1.07 : 0.035,
      onHip ? 0.778 + 0.01 * breath : -0.179 - 0.018 * breath,
      'ZXY',
    );
    lower.rotation.set(onHip ? -1.27 : -0.205, 0, onHip ? 0 : -0.029, 'ZXY');
    wrist.rotation.set(onHip ? 0.08 : -0.036, onHip ? 0.18 : -0.105, onHip ? -0.13 : 0.05, 'ZXY');
    fingers.scale.y = 1 - fist * 0.57;
    fingers.rotation.x = -fist * 0.66;
    thumb.rotation.x = 0;
  }
  pelvis.rotation.y = 0.009 * nod;
  for (const { s, upper, knee, ankle } of legs) {
    const legZ = s * 0.058;
    upper.rotation.set(s < 0 ? -0.055 : 0.024, s * 0.023, legZ);
    knee.rotation.x = s < 0 ? 0.082 : -0.029;
    ankle.rotation.set(s < 0 ? -0.024 : 0, s * 0.105, -legZ * 0.78);
  }
}

function bindAvatar(root, bindings) {
  restPose(bindings);
  return { root, bindings, dispose: () => disposeObject(root) };
}
