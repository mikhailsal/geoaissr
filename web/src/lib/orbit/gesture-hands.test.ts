import { expect, test } from 'bun:test';
import { Vector3 } from 'three';
import { AVATAR_GESTURES, defaultAvatar, type AvatarGesture } from '../../../../shared/avatar';
import { buildRig } from './painter';
import { poseRig } from './pose';
import { PALM } from './reach';
import type { OrbitArm, OrbitRig } from './rig';
import { gestureDuration } from './types';

function avatar(robot: boolean): OrbitRig {
  return buildRig({
    appearance: defaultAvatar(robot),
    gesture: null,
    width: 208,
    height: 320,
    visible: true,
    reduced: false,
    yaw: 0,
    gazeX: 0,
    gazeY: 0,
  }).rig;
}

function frame(rig: OrbitRig, kind: AvatarGesture | null, ms: number, reduced = false): void {
  const gesture = kind && ms >= 0 && ms < gestureDuration[kind] ? { kind, at: 0 } : null;
  poseRig(rig, { gesture, reduced, yaw: 0, gazeX: 0, gazeY: 0 }, ms, ms / 1000);
  rig.root.updateMatrixWorld(true);
}

function hand({ wrist, fingers, thumb }: OrbitArm) {
  const origin = wrist.getWorldPosition(new Vector3());
  return {
    center: wrist.localToWorld(PALM.clone()),
    palm: new Vector3(0, 0, 1).transformDirection(wrist.matrixWorld),
    tips: new Vector3(0, -1, 0).transformDirection(fingers.matrixWorld),
    thumb: thumb.getWorldPosition(new Vector3()).sub(origin),
  };
}

function hands(rig: OrbitRig) {
  const [left, right] = rig.bindings.arms;
  if (!left || !right) throw new Error('Expected two hands');
  return [hand(left), hand(right)] as const;
}

function clapGap(rig: OrbitRig, active: boolean): number {
  const [left, right] = hands(rig);
  const across = right.center.clone().sub(left.center);
  // A distance alone cannot distinguish crossed hands or a backhand clap.
  expect(across.x).toBeGreaterThan(0.14);
  const gap = across.length();
  if (!active) return gap;
  across.normalize();
  expect(left.palm.dot(across)).toBeGreaterThan(0.9);
  expect(right.palm.dot(across)).toBeLessThan(-0.9);
  for (const h of [left, right]) {
    expect(h.tips.y).toBeGreaterThan(0.55);
    expect(h.thumb.z).toBeLessThan(0);
  }
  return gap;
}

function applause(rig: OrbitRig): void {
  let beats = 0;
  let open = false;
  for (let ms = -16; ms <= gestureDuration.clap + 320; ms += 16) {
    frame(rig, 'clap', ms);
    const active = ms >= 480 && ms <= 1936;
    const gap = clapGap(rig, active);
    if (active && gap > 0.45) open = true;
    if (open && gap < 0.17) {
      beats++;
      open = false;
    }
  }
  expect(beats).toBeGreaterThanOrEqual(4);
  // The front of the rounded palm is 0.073 units above its centre.
  frame(rig, 'clap', 1000, true);
  expect(clapGap(rig, true)).toBeCloseTo(0.146, 2);
}

function checkFists(rig: OrbitRig): void {
  frame(rig, 'box', 240);
  const knuckles = rig.bindings.arms.map((arm) => {
    expect(arm.glove.visible).toBe(false);
    return arm.wrist.localToWorld(new Vector3(0, -0.151, 0.015));
  });
  const [a, b] = knuckles;
  if (!a || !b) throw new Error('Missing knuckles');
  expect(a.distanceTo(b)).toBeLessThan(0.025);
  expect(rig.bindings.chest.worldToLocal(a).x).toBeLessThan(0);
  expect(rig.bindings.chest.worldToLocal(b).x).toBeGreaterThan(0);
  // Sample the two straight punches and the forward reach of a squat.
  for (const [kind, ms, side] of [
    ['box', 750, 1],
    ['box', 1380, -1],
    ['squat', 650, 0],
  ] as const) {
    frame(rig, kind, ms);
    for (const arm of rig.bindings.arms) {
      if (side && arm.s !== side) continue;
      expect(arm.glove.visible).toBe(kind === 'box');
      const thumbSide = new Vector3(arm.s, 0, 0).transformDirection(arm.wrist.matrixWorld);
      expect(thumbSide.y).toBeGreaterThan(0.9);
    }
  }
}

function checkAnimatedBoxing(rig: OrbitRig): void {
  frame(rig, 'box', -512);
  const [left, right] = rig.bindings.arms;
  if (!left || !right) throw new Error('Missing fists');
  let nearest = Infinity;
  let gloved = false;
  for (let ms = -16; ms <= 1392; ms += 16) {
    frame(rig, 'box', ms);
    gloved ||= left.glove.visible || right.glove.visible;
    if (!gloved && ms >= 0) {
      const a = left.wrist.localToWorld(new Vector3(0, -0.151, 0.015));
      const b = right.wrist.localToWorld(new Vector3(0, -0.151, 0.015));
      nearest = Math.min(nearest, a.distanceTo(b));
      expect(rig.bindings.chest.worldToLocal(a).x).toBeLessThan(0);
      expect(rig.bindings.chest.worldToLocal(b).x).toBeGreaterThan(0);
    }
    // End of the jab and cross holds, without jumping over the easing frames.
    const fist = ms === 768 ? right : ms === 1392 ? left : null;
    if (!fist) continue;
    expect(fist.glove.visible).toBe(true);
    const thumbSide = new Vector3(fist.s, 0, 0).transformDirection(fist.wrist.matrixWorld);
    expect(thumbSide.y).toBeGreaterThan(0.9);
  }
  expect(nearest).toBeLessThan(0.025);
}

// Off-axis landmarks capture rotation as well as travel, including the root's spin.
function landmarks({ root, bindings }: OrbitRig): Vector3[] {
  const { movement, chest, pelvis, head, arms, legs } = bindings;
  const joints = [root, movement, chest, pelvis, head];
  for (const arm of arms) joints.push(arm.upper, arm.lower, arm.wrist, arm.fingers, arm.thumb);
  for (const leg of legs) joints.push(leg.upper, leg.knee, leg.ankle);
  return joints.map((joint) => new Vector3(0, 0, 0.1).applyMatrix4(joint.matrixWorld));
}

function poseDelta(rig: OrbitRig, reference: OrbitRig): number {
  const idle = landmarks(reference);
  let largest = 0;
  for (const [i, point] of landmarks(rig).entries()) {
    const matched = idle[i];
    if (!matched) throw new Error('Missing idle landmark');
    largest = Math.max(largest, point.distanceTo(matched));
  }
  return largest;
}

function checkPresentedHands(rig: OrbitRig): void {
  for (const [kind, first, last] of [
    ['gg', 560, 928],
    ['laugh', 608, 608],
    ['kick', 256, 880],
    ['flip', 976, 976],
  ] as const) {
    frame(rig, kind, -512);
    for (let ms = -16; ms <= last; ms += 16) {
      frame(rig, kind, ms);
      if (ms !== first && ms !== last) continue;
      // The chest turns with the kick and the camera sees the flip at an angle.
      const chest = rig.bindings.chest.matrixWorld;
      for (const arm of rig.bindings.arms) {
        const { palm } = hand(arm);
        if (kind === 'laugh') {
          const belly = new Vector3(0, 0, -1).transformDirection(chest);
          expect(palm.dot(belly)).toBeGreaterThan(0.85);
          continue;
        }
        const inward = new Vector3(-arm.s, 0, 0).transformDirection(chest);
        expect(palm.dot(inward)).toBeGreaterThan(0.65);
        if (kind === 'gg') {
          // The thumb tip, not just the wrist, must clear the curled fingers.
          const tip = arm.thumb.localToWorld(new Vector3(arm.s * 0.088, -0.14, 0.058));
          const knuckle = arm.fingers.localToWorld(new Vector3(arm.s * 0.075, 0, 0));
          expect(tip.y - knuckle.y).toBeGreaterThan(0.1);
        }
      }
    }
  }
}

for (const robot of [false, true]) {
  const base = robot ? 'robot' : 'human';
  test(`${base} claps palm to palm and holds contact in reduced motion`, () => {
    const rig = avatar(robot);
    try {
      applause(rig);
    } finally {
      rig.dispose();
    }
  });

  test(`${base} touches bare knuckles and leads forward reaches with thumbs up`, () => {
    const rig = avatar(robot);
    try {
      checkFists(rig);
      checkAnimatedBoxing(rig);
    } finally {
      rig.dispose();
    }
  });

  test(`${base} turns palms toward the body for GG, laughter, kick and landing`, () => {
    const rig = avatar(robot);
    try {
      checkPresentedHands(rig);
    } finally {
      rig.dispose();
    }
  });

  test(`${base} hands stay attached and return to idle after every gesture`, () => {
    const rig = avatar(robot);
    const reference = avatar(robot);
    try {
      for (const kind of AVATAR_GESTURES) {
        for (const reduced of [false, true]) checkReturn(rig, reference, kind, reduced);
      }
    } finally {
      rig.dispose();
      reference.dispose();
    }
  });
}

function checkReturn(
  rig: OrbitRig,
  reference: OrbitRig,
  kind: AvatarGesture,
  reduced: boolean,
): void {
  frame(reference, null, -500, reduced);
  let largest = 0;
  frame(rig, kind, -500, reduced);
  const idle = hands(rig);
  const end = gestureDuration[kind];
  for (let ms = 0; ms <= end + 320; ms += 40) {
    frame(rig, kind, ms, reduced);
    if (ms < end) {
      frame(reference, null, ms, reduced);
      largest = Math.max(largest, poseDelta(rig, reference));
    }
    for (const arm of rig.bindings.arms) {
      const reach = arm.upper.getWorldPosition(new Vector3()).distanceTo(hand(arm).center);
      expect(reach).toBeLessThan(0.77);
    }
  }
  // At least one joint must move by a palm radius beyond time-matched idle sway.
  expect(largest).toBeGreaterThan(0.07);
  const returned = hands(rig);
  for (const side of [0, 1] as const) {
    expect(returned[side].palm.dot(idle[side].palm)).toBeGreaterThan(0.97);
    expect(returned[side].center.distanceTo(idle[side].center)).toBeLessThan(0.13);
  }
}
