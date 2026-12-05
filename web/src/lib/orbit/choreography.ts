import { addSpin, performEmote } from './emotes';
import { clonePose, mixPose, restPose, type Pose } from './skeleton';
import type { Build } from './stance';
import { isAcrobatic, performStunt, stuntRoot, type Acrobatic, type RootMotion } from './stunts';
import type { Layer, MotionSample } from './timeline';

type Emote = Exclude<Layer['kind'], Acrobatic>;

const acrobatic = (layer: Layer): layer is Layer & { kind: Acrobatic } => isAcrobatic(layer.kind);

/** The joint targets at idle time `t` seconds for everything the figure is doing. */
export function composePose(t: number, sample: MotionSample, build: Build): Pose {
  const rest = restPose(t);
  const pose = clonePose(rest);
  let ground = 0;
  let planted = 0;
  for (const layer of sample.layers) {
    const performed = clonePose(rest);
    if (acrobatic(layer)) performStunt(performed, layer, build);
    else performEmote(performed, layer as Layer & { kind: Emote });
    mixPose(pose, performed, layer.weight);
    // Feet that one pose keeps on the floor stay there while it fades into another.
    if (layer.weight <= 0) continue;
    ground = Math.max(ground, performed.body.ground);
    planted = Math.max(planted, performed.body.planted);
  }
  pose.body.ground = ground;
  pose.body.planted = planted;
  addSpin(pose, sample.windup, sample.drive);
  return pose;
}

/** The stunt that carries the whole figure, if one is running. */
export function composeRoot(sample: MotionSample): RootMotion | null {
  for (let i = sample.layers.length - 1; i >= 0; i--) {
    const layer = sample.layers[i];
    if (layer && acrobatic(layer)) return stuntRoot(layer);
  }
  return null;
}
