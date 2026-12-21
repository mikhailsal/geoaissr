import type { Group } from 'three';
import { drawEarrings, drawEyewear, drawHeadwear, drawNeckwear } from './accessory';
import { HAT_BRIMS, drawBoxingGlove, drawHand, drawKneeBall, tuckUnderHat } from './body';
import { drawFace } from './body/head';
import { restPose } from './body/rest-pose';
import {
  drawBeanie,
  drawClassicHair,
  drawClassicSleeve,
  drawClassicTop,
  drawHeadset,
  drawShades,
  isClassicHair,
  isClassicTop,
} from './classic';
import { combine, disposeObject } from './combine';
import { faceZ } from './face-surface';
import { drawBeard, drawMustache } from './facial-hair';
import { applyHairDye, drawHairStyle } from './hair';
import { dark, group } from './kit';
import { pigment, validLook, type Look } from './look';
import { drawLeg, drawShoe, drawWaist, skirtOf } from './lower';
import { shapeBody, shapeHead } from './proportions';
import { profile } from './shapes';
import type { HeadDecorator, OrbitArm, OrbitBindings, OrbitLeg, OrbitRig } from './types';
import { drawSleeves, drawTop, ponchoOf } from './wardrobe';

/** The hair, dyed, and cut where a hat covers it. */
function drawHair(head: Group, look: Look): void {
  const g = group(head);
  if (isClassicHair(look.hair)) drawClassicHair(g, look.hair, look.hairColor);
  else drawHairStyle(g, look.hair, look.hairColor);
  if (look.dye !== 'solid') applyHairDye(g, look.dye, look.dyeColor);
  const brim = HAT_BRIMS.get(look.gear);
  if (brim !== undefined) tuckUnderHat(g, brim);
}

function drawGear(head: Group, look: Look): void {
  if (look.gear === 'headset') drawHeadset(head, look.gearColor);
  else if (look.gear === 'beanie') drawBeanie(head, look.gearColor);
  else if (look.gear !== 'none') drawHeadwear(head, look.gear, look.gearColor, look.hair);
}

function drawGlasses(head: Group, look: Look): void {
  if (look.eyewear === 'shades') drawShades(head, look.eyewearColor);
  else if (look.eyewear !== 'none') drawEyewear(head, look.eyewear, look.eyewearColor);
}

/** The top with its neckwear, and the neck that shows above the collar. */
function drawTorso(chest: Group, look: Look): void {
  if (isClassicTop(look.outfit)) drawClassicTop(chest, look.outfit, look.color);
  else drawTop(chest, look.outfit, look.color);
  drawNeckwear(chest, look.neckwear, look.neckColor);
  // The beard tapers away on either side of the jaw. Neither renderer casts
  // shadows, so bake the shade of the overhanging hair into the exposed neck.
  const covered = ['longwaves', 'hime', 'shag', 'mullet'].includes(look.hair);
  const shade = look.beard === 'full' ? 0.88 : 0.56;
  profile(
    chest,
    [
      [0.707, 0.135, 0.122, 0.002],
      [0.753, 0.15, 0.127, 0.004],
      [0.891, 0.156, 0.135, 0.009],
      [1.027, 0.164, 0.146, 0.022],
      [1.085, 0.147, 0.134, 0.016],
    ],
    covered ? dark(look.skin, shade) : look.skin,
    { segments: 28 },
  );
}

function buildArm(chest: Group, s: number, look: Look): OrbitArm {
  const upper = group(chest, s * 0.37, 0.725, 0, true);
  const lower = group(upper, 0, -0.351, 0, true);
  if (isClassicTop(look.outfit)) drawClassicSleeve(upper, lower, s, look.outfit, look.color);
  else drawSleeves(upper, lower, s, look.outfit, look.color, look.skin);
  upper.rotation.set(-0.08, 0, s * 0.165, 'ZXY');
  lower.rotation.set(s < 0 ? -0.18 : -0.25, 0, 0, 'ZXY');
  const wrist = group(lower, 0, -0.311, 0.002, true);
  const { fingers, thumb } = drawHand(wrist, s, look.skin);
  // A boxing glove over each hand. It stays hidden until the stage animator shows it.
  const glove = group(wrist, 0, 0, 0, true);
  drawBoxingGlove(glove, s);
  return { s, upper, lower, wrist, fingers, thumb, glove };
}

function buildLeg(pelvis: Group, s: number, look: Look): OrbitLeg {
  const upper = group(pelvis, s * 0.181, 0, 0, true);
  const knee = group(upper, 0, -0.351, 0, true);
  const ankle = group(knee, 0, -0.287, 0, true);
  drawLeg(upper, knee, s, look.bottom, look.bottomColor, look.skin);
  drawKneeBall(upper, knee, look.bottom === 'bloomers' ? 2 : 1);
  drawShoe(ankle, s, look.shoe, look.shoeColor, look.color, look.skin);
  return { s, upper, knee, ankle };
}

/**
 * Builds the figure for an appearance: its joints, and on each joint one mesh per surface.
 * `decorateHead` runs before the parts are merged, so what it adds follows the same skeleton.
 */
export function createAvatar(
  appearance: Parameters<typeof validLook>[0],
  decorateHead?: HeadDecorator,
): OrbitRig {
  const look = validLook(appearance);
  const root = group(null),
    movement = group(root, 0, 0, 0, true);
  root.name = 'Orbit avatar';
  const chest = group(movement, 0, 0.916, 0, true);
  drawTorso(chest, look);
  const head = group(chest, 0, 0.991, 0.017, true);
  const face = drawFace(head, look);
  drawMustache(head, look.mustache, pigment(look, 'mustacheColor'));
  drawBeard(head, look.beard, pigment(look, 'beardColor'), look.skin);
  drawHair(head, look);
  drawGear(head, look);
  drawGlasses(head, look);
  drawEarrings(head, look.earrings, look.earringColor);
  const performanceShades = look.eyewear === 'none' ? group(head, 0, 0, 0, true) : null;
  if (performanceShades) drawShades(performanceShades);
  const arms = [-1, 1].map((s) => buildArm(chest, s, look));

  const pelvis = group(movement, 0, 0.836, 0, true);
  drawWaist(pelvis, look.bottom, look.bottomColor);
  const skirt = skirtOf(pelvis);
  const legs = [-1, 1].map((s) => buildLeg(pelvis, s, look));
  decorateHead?.(head, faceZ);
  combine(root);
  shapeHead(head, look.faceShape);
  shapeBody(movement, head, look.build);
  const bindings: OrbitBindings = {
    movement,
    chest,
    head,
    ...face,
    performanceShades,
    arms,
    pelvis,
    skirt,
    legs,
  };
  const poncho = ponchoOf(chest);
  if (poncho) bindings.poncho = poncho;
  restPose(bindings);
  return {
    root,
    bindings,
    dispose: () => {
      disposeObject(root);
    },
  };
}
