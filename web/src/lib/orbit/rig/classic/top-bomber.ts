import type { Object3D } from 'three';
import { CREAM, PI, at, dark, group, oval, pale, patch, tint, type Paint, type Vec3 } from '../kit';
import { cord, ellipseLine, emblem, profile, signedPow, strand } from '../shapes';
import { TORSO_GAP, TORSO_ROWS } from './top-rows';

// The knit collar of the jacket, the body, and the hem band.
function drawShell(parent: Object3D, col: Paint, trim: Paint): void {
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
}

function drawCollar(parent: Object3D, col: Paint): void {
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
}

// The zipped front edge and the pocket flap on each side.
function drawFrontEdges(parent: Object3D, col: Paint): void {
  for (const s of [-1, 1]) {
    const outline: Vec3[] = TORSO_ROWS.map(([y, rx, rz], i) => {
      const a = at(TORSO_GAP, i);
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
    const zip: Vec3[] = outline.map(([x, y, z]) => [x - s * 0.002, y, z + 0.008]);
    cord(parent, zip, 0.0042, '#ebcca1', { steps: 26, sides: 6, surface: 'metal' });
    const p = group(parent, s * 0.246, 0.241, 0.195);
    p.rotation.y = s * 0.47;
    p.rotation.z = s * -0.34;
    patch(p, dark(col, 0.48), [0, 0, 0.001], [0.045, 0.196, 0.01], 0.014);
    patch(p, pale(col, 0.07), [s * 0.008, 0, 0.007], [0.022, 0.173, 0.009], 0.008);
  }
}

// The orbit badge, the name tape and the buckle on the front.
function drawFrontBadges(parent: Object3D, trim: Paint): void {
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
}

function drawBack(parent: Object3D, col: Paint): void {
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
  ellipseLine(badge, [0, 0, 0.002], [0.125, 0.054], 0.38, pale(col, 0.29), 0.0055);
  oval(badge, pale(col, 0.25), [0, 0, 0.002], [0.06, 0.06, 0.008], null, 'soft', true);
}

export function drawBomber(parent: Object3D, col: Paint): void {
  const trim = dark(col, 0.64);
  drawShell(parent, col, trim);
  drawCollar(parent, col);
  drawFrontEdges(parent, col);
  drawFrontBadges(parent, trim);
  drawBack(parent, col);
}
