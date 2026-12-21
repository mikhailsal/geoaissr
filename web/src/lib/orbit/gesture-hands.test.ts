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

function frame(rig: OrbitRig, kind: AvatarGesture, ms: number, reduced = false): void {
  const gesture = ms < 0 || ms >= gestureDuration[kind] ? null : { kind, at: 0 };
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
    } finally {
      rig.dispose();
    }
  });

  test(`${base} hands stay attached and return to idle after every gesture`, () => {
    const rig = avatar(robot);
    try {
      for (const kind of AVATAR_GESTURES) {
        for (const reduced of [false, true]) checkReturn(rig, kind, reduced);
      }
    } finally {
      rig.dispose();
    }
  });
}

function checkReturn(rig: OrbitRig, kind: AvatarGesture, reduced: boolean): void {
  frame(rig, kind, -500, reduced);
  const idle = hands(rig);
  const end = gestureDuration[kind];
  for (let ms = 0; ms <= end + 320; ms += 40) {
    frame(rig, kind, ms, reduced);
    for (const arm of rig.bindings.arms) {
      const reach = arm.upper.getWorldPosition(new Vector3()).distanceTo(hand(arm).center);
      expect(reach).toBeLessThan(0.77);
    }
  }
  const returned = hands(rig);
  for (const side of [0, 1] as const) {
    expect(returned[side].palm.dot(idle[side].palm)).toBeGreaterThan(0.97);
    expect(returned[side].center.distanceTo(idle[side].center)).toBeLessThan(0.13);
  }
}
