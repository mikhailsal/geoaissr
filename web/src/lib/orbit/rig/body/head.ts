import { BufferAttribute, Color, SRGBColorSpace, type Group } from 'three';
import { drawBrow, drawEye, drawFreckles, drawMark, drawNose } from '../face';
import { FACE, FACE_POW, faceSection, faceStroke, faceZ, type FaceSection } from '../face-surface';
import { at, attribute, dark, group, oval, tint } from '../kit';
import { pigment, type Look } from '../look';
import { profile } from '../shapes';
import type { OrbitEye } from '../types';

/** The parts of a face the animator moves. */
export interface FaceJoints {
  eyes: OrbitEye[];
  brows: Group[];
  smile: Group;
  mouth: Group;
}

// The blush is painted onto the vinyl surface, so it follows the face in
// profile and never catches a separate rim or highlights from the stage.
function drawSkin(head: Group, skin: string): void {
  const sections: FaceSection[] = [];
  for (let i = 1; i < FACE.length; i++) {
    const a = at(FACE, i - 1),
      b = at(FACE, i),
      steps = Math.max(1, Math.ceil((b[0] - a[0]) / 0.041));
    for (let j = 0; j < steps; j++) sections.push(faceSection(a[0] + ((b[0] - a[0]) * j) / steps));
  }
  sections.push(at(FACE, FACE.length - 1));
  const faceMesh = profile(head, sections, skin, { segments: 72, power: FACE_POW });
  const positions = attribute(faceMesh.geometry, 'position');
  const paints = new Float32Array(positions.count * 3);
  const base = new Color(skin),
    warmRGB = base.clone().convertLinearToSRGB();
  const blush = new Color().setRGB(
    Math.min(1, warmRGB.r * 1.045),
    warmRGB.g * 0.84,
    warmRGB.b * 0.89,
    SRGBColorSpace,
  );
  const color = new Color();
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
  faceMesh.geometry.setAttribute('color', new BufferAttribute(paints, 3));
}

function drawEars(head: Group, skin: string): void {
  const warm = tint(skin, '#bd6855', 0.31);
  for (const s of [-1, 1]) {
    oval(head, skin, [s * 0.642, 0.48, 0.005], [0.123, 0.162, 0.097], [0.025, 0, s * -0.17]);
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
}

function drawEyes(head: Group, look: Look): Pick<FaceJoints, 'eyes' | 'brows'> {
  const eyes: OrbitEye[] = [],
    brows: Group[] = [];
  for (const s of [-1, 1]) {
    const ex = s * 0.257,
      ey = 0.573;
    const eye = group(head, ex, ey, faceZ(ex, ey) + 0.006, true);
    eye.rotation.y = s * 0.29;
    eye.rotation.z = -s * 0.025;
    drawEye(eye, s, look.eyeStyle, look.eyeColor);
    eyes.push({ s, eye, x: ex, y: ey, z: eye.position.z });
    const brow = group(head, 0, 0, 0, true);
    drawBrow(brow, s, look.brow, pigment(look, 'browColor'));
    brows.push(brow);
  }
  return { eyes, brows };
}

/** The closed smile and the open mouth that replaces it when the figure is happy. */
function drawMouth(head: Group, skin: string): Pick<FaceJoints, 'smile' | 'mouth'> {
  const lip = dark(tint(skin, '#9a4d47', 0.74), 0.24);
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
  return { smile, mouth };
}

/** The head with its ears, eyes, brows, freckles, mark, nose and mouth. */
export function drawFace(head: Group, look: Look): FaceJoints {
  drawSkin(head, look.skin);
  drawEars(head, look.skin);
  const { eyes, brows } = drawEyes(head, look);
  drawFreckles(head, look.freckles, look.skin);
  drawMark(head, look.mark, look.skin);
  drawNose(head, look.nose, look.skin);
  return { eyes, brows, ...drawMouth(head, look.skin) };
}
