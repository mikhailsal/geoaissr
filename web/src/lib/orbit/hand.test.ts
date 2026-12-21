import { expect, test } from 'bun:test';
import { OrthographicCamera, Vector3, type Group } from 'three';
import { defaultAvatar } from '../../../../shared/avatar';
import { composePose } from './choreography';
import { isMesh } from './hull';
import { buildRig } from './painter';
import { poseRig } from './pose';
import { createAvatar, Rasterizer, type OrbitArm } from './rig';
import { motionEnd, nextMotion, sampleMotion } from './timeline';
import type { OrbitGesture, StageState } from './types';

// Isolate each animated finger group head-on at 100 pixels per world unit.
// Count opaque runs across the distal fingers, not meshes hidden inside a mitten.
function runs(pixels: Uint8ClampedArray, row: number): number {
  let count = 0;
  let solid = false;
  for (let x = 0; x < 32; x++) {
    const filled = Boolean(pixels[4 * (32 * row + x) + 3]);
    if (filled && !solid) count++;
    solid = filled;
  }
  return count;
}

test('both relaxed hands have four distinct fingertip silhouettes at lobby scale', () => {
  const rig = createAvatar(defaultAvatar(false));
  try {
    const raster = new Rasterizer();
    raster.setSize(32, 20);
    const camera = new OrthographicCamera(-0.16, 0.16, 0.04, -0.16);
    camera.position.z = 1;
    for (const { fingers } of rig.bindings.arms) {
      const isolated = fingers.clone();
      isolated.position.set(0, 0, 0);
      const pixels = raster.render(isolated, camera);
      expect([10, 11, 12].some((row) => runs(pixels, row) === 4)).toBe(true);
    }
  } finally {
    rig.dispose();
  }
});

// The combiner bakes each surface into its joint's own coordinates.
function vertices(joint: Group): Vector3[] {
  const points: Vector3[] = [];
  for (const mesh of joint.children.filter(isMesh)) {
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      points.push(new Vector3().fromBufferAttribute(positions, i));
    }
  }
  return points;
}

function checkPalm({ upper, thumb, fingers, glove }: OrbitArm): void {
  // Derive the anatomical side from the shoulder, not the hand generator's sign.
  const side = Math.sign(upper.position.x);
  expect(thumb.position.x * side).toBeGreaterThan(0);
  expect(thumb.position.z).toBeGreaterThan(0);
  const tip = vertices(thumb).reduce((a, b) => (a.y < b.y ? a : b));
  expect(tip.x * side).toBeGreaterThan(0);
  expect(tip.z).toBeGreaterThan(0);

  // Outside the central pair, the index reaches farther down than the pinky.
  const digits = vertices(fingers);
  const reach = (sign: number) =>
    Math.max(...digits.filter((p) => p.x * sign > 0.08).map((p) => -p.y));
  expect(reach(side)).toBeGreaterThan(reach(-side));
  const padding = vertices(glove).map((p) => p.x * side);
  expect(Math.max(...padding)).toBeGreaterThan(-Math.min(...padding));
}

function checkHangingHand({ wrist, thumb, fingers }: OrbitArm): void {
  const origin = wrist.getWorldPosition(new Vector3());
  const palm = new Vector3(0, 0, 1).transformDirection(wrist.matrixWorld);
  const tip = fingers.localToWorld(new Vector3(0, -0.12, 0));
  expect(origin.x).toBeLessThan(0);
  expect(palm.x).toBeGreaterThan(0.9);
  expect(thumb.getWorldPosition(new Vector3()).z).toBeGreaterThan(origin.z);
  expect(tip.clone().sub(origin).normalize().y).toBeLessThan(-0.9);
}

test('idle human and robot palms face the thigh with thumbs forward', () => {
  for (const robot of [false, true]) {
    const state: StageState = {
      appearance: defaultAvatar(robot),
      gesture: null,
      yaw: 0,
      gazeX: 0,
      gazeY: 0,
      width: 208,
      height: 320,
      visible: true,
      reduced: false,
    };
    const { rig } = buildRig(state);
    try {
      const free = rig.bindings.arms.find((arm) => arm.upper.position.x < 0);
      if (!free) throw new Error('Missing hanging arm');
      for (const reduced of [false, true]) {
        poseRig(rig, { ...state, reduced }, 0, 0);
        checkHangingHand(free);
      }
    } finally {
      rig.dispose();
    }
  }
});

function checkWave({ wrist, fingers, thumb }: OrbitArm): void {
  const origin = wrist.getWorldPosition(new Vector3());
  const up = fingers.localToWorld(new Vector3(0, -0.12, 0));
  const palm = new Vector3(0, 0, 1).transformDirection(wrist.matrixWorld);
  expect(origin.x).toBeGreaterThan(0);
  expect(up.y).toBeGreaterThan(origin.y);
  expect(palm.z).toBeGreaterThan(0);
  // On the raised screen-right hand the thumb belongs left of the palm.
  expect(thumb.getWorldPosition(new Vector3()).x).toBeLessThan(origin.x);
}

test('human and robot thumbs point out at rest and in during a wave', () => {
  for (const robot of [false, true]) {
    const state: StageState = {
      appearance: defaultAvatar(robot),
      gesture: { kind: 'wave', at: 0 },
      yaw: 0,
      gazeX: 0,
      gazeY: 0,
      width: 208,
      height: 320,
      visible: true,
      reduced: false,
    };
    const { rig } = buildRig(state);
    try {
      const { arms } = rig.bindings;
      expect(arms).toHaveLength(2);
      for (const arm of arms) checkPalm(arm);
      poseRig(rig, state, 1250, 1.25);
      const waving = arms.find((arm) => arm.upper.position.x > 0);
      if (!waving) throw new Error('Missing waving arm');
      checkWave(waving);
      const free = arms.find((arm) => arm.upper.position.x < 0);
      if (!free) throw new Error('Missing hanging arm');
      checkHangingHand(free);
      poseRig(rig, { ...state, reduced: true }, 1250, 1.25);
      checkWave(waving);
      checkHangingHand(free);
    } finally {
      rig.dispose();
    }
  }
});

function freeArm(gesture: OrbitGesture | null, ms: number) {
  const build = { scaleY: 1, sway: 0.25 };
  return composePose(ms / 1000, sampleMotion(gesture, ms), build).arms[0];
}

test('full-weight gestures start and return with the hanging forearm', () => {
  const loops = ['split', 'box', 'prisyadka'] as const;
  for (const kind of [...loops, 'jump', 'flip', 'kick', 'squat', 'jacks'] as const) {
    const gesture = { kind, at: 0 };
    const end = motionEnd(gesture);
    for (const ms of [0, end - 1, end]) {
      const idle = freeArm(null, ms);
      const arm = freeArm(gesture, ms);
      expect(arm.ey).toBeCloseTo(idle.ey, 3);
      expect(arm.wy).toBeCloseTo(idle.wy, 3);
    }
  }
});

test('the split and jump still reach their authored open-hand targets', () => {
  for (const kind of ['split', 'jump'] as const) {
    const gesture = { kind, at: 0 };
    const arm = freeArm(gesture, motionEnd(gesture) / 2);
    expect(arm.ey).toBeCloseTo(0);
    expect(arm.wy).toBeCloseTo(0);
    expect(arm.fist).toBeCloseTo(0.05);
    expect(arm.az).toBeLessThan(-2);
  }
});

test('starting a stunt or shaped loop keeps the outgoing emote arm at the switch', () => {
  const emote = nextMotion(null, 'gg', 0);
  const before = freeArm(emote, 1000);
  expect(before.ey).toBeCloseTo(0);
  for (const kind of ['jump', 'kick', 'box', 'split', 'prisyadka'] as const) {
    const next = nextMotion(emote, kind, 1000);
    const after = freeArm(next, 1000);
    expect(after.ey).toBeCloseTo(before.ey);
    expect(after.wy).toBeCloseTo(before.wy);
    expect(after.ex).toBeCloseTo(before.ex);
  }
});

test('the forearm unwinds as the hand reaches the hip or the gloves meet', () => {
  const hip = freeArm({ kind: 'prisyadka', at: 0 }, 310);
  expect(hip.ex).toBeCloseTo(-1.27);
  expect(hip.ey).toBeCloseTo(0);
  const knock = freeArm({ kind: 'box', at: 0 }, 350);
  expect(knock.wy).toBeCloseTo(-0.59);
  expect(knock.ey).toBeCloseTo(0);
});

test('the free arm reaches forward during a squat and overhead in an open jack', () => {
  const squat = nextMotion(null, 'squat', 0);
  const forward = freeArm(squat, motionEnd(squat) / 2);
  expect(forward.ax).toBeCloseTo(-1.9);
  expect(forward.ey).toBeCloseTo(0);
  const jacks = nextMotion(null, 'jacks', 0);
  const star = freeArm(jacks, motionEnd(jacks) / 4);
  expect(star.az).toBeCloseTo(-2.46);
  expect(star.ey).toBeCloseTo(0);
});

test('a late repeat keeps the current release and eases back into the next reach', () => {
  for (const kind of ['kick', 'squat', 'jacks'] as const) {
    const once = nextMotion(null, kind, 0);
    const end = motionEnd(once);
    const press = end - 40;
    const twice = nextMotion(once, kind, press);
    const leaving = freeArm(once, press);
    expect(leaving.ey).toBeGreaterThan(0);
    expect(freeArm(twice, press).ey).toBeCloseTo(leaving.ey);
    expect(freeArm(twice, end).ey).toBeCloseTo(freeArm(null, end).ey);
    expect(freeArm(twice, end * 1.25).ey).toBeCloseTo(0);
  }
});
