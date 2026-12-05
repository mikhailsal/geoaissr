import { expect, test } from 'bun:test';
import { createAvatar, type OrbitRig } from '@geoaissr/orbit-rig';
import { Mesh, type Group, type Object3D, type Vector3 } from 'three';
import { defaultAvatar } from '../../../../shared/avatar';
import presets from '../../../../shared/avatar-presets.json';
import { Animator } from './animator';
import { PALM } from './reach';
import { gestureDuration } from './types';

const isMesh = (part: Object3D): part is Mesh => part instanceof Mesh;

/** How far a point lies under the surface of a body part, found by scanning its vertices. */
function sunk(point: Vector3, part: Group): number {
  const local = part.worldToLocal(point.clone());
  const radius = Math.hypot(local.x, local.z);
  const angle = Math.atan2(local.x, local.z);
  let surface = 0;
  for (const child of part.children) {
    if (!isMesh(child)) continue;
    const position = child.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      if (Math.abs(position.getY(i) - local.y) > 0.03) continue;
      const turn = Math.atan2(position.getX(i), position.getZ(i)) - angle;
      if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.1) continue;
      surface = Math.max(surface, Math.hypot(position.getX(i), position.getZ(i)));
    }
  }
  return surface - radius;
}

function look(id: string) {
  const preset = presets.find((candidate) => candidate.id === id);
  return { ...defaultAvatar(false), ...(preset ? preset.changes : { build: id }) };
}

/** The deepest either palm goes under the head while the gesture is at full strength. */
function deepest(rig: OrbitRig, gesture: 'joy' | 'cool', reach: boolean): number {
  const animator = new Animator(rig, reach);
  let worst = -Infinity;
  let seconds = 1;
  for (const progress of [0.35, 0.5, 0.65]) {
    const state = { gesture: { kind: gesture, at: 0 }, yaw: 0, gazeX: 0, gazeY: 0 };
    animator.pose({ ...state, reduced: false }, progress * gestureDuration[gesture], seconds++);
    rig.root.updateMatrixWorld(true);
    for (const arm of rig.bindings.arms)
      worst = Math.max(worst, sunk(arm.wrist.localToWorld(PALM.clone()), rig.bindings.head));
  }
  return worst;
}

for (const [id, gesture] of [
  ['moss', 'joy'],
  ['rodeo', 'cool'],
  ['chibi', 'joy'],
  ['chibi', 'cool'],
] as const) {
  test(`the ${id} look keeps its hands outside the head during ${gesture}`, () => {
    const rig = createAvatar(look(id));
    try {
      // The choreography alone puts the palms inside a big head: the reported fault.
      expect(deepest(rig, gesture, false)).toBeGreaterThan(0.05);
      expect(deepest(rig, gesture, true)).toBeLessThan(0.02);
    } finally {
      rig.dispose();
    }
  });
}

test('a hand that touches nothing is posed exactly as the choreography asks', () => {
  const joints = (reach: boolean): number[] => {
    const rig = createAvatar(defaultAvatar(false));
    try {
      const state = { gesture: { kind: 'wave', at: 0 }, yaw: 0.3, gazeX: 0, gazeY: 0 } as const;
      new Animator(rig, reach).pose({ ...state, reduced: false }, 1200, 5);
      rig.root.updateMatrixWorld(true);
      return rig.bindings.arms.flatMap((arm) => arm.wrist.matrixWorld.toArray());
    } finally {
      rig.dispose();
    }
  };
  const plain = joints(false);
  joints(true).forEach((value, i) => {
    expect(value).toBeCloseTo(plain[i] ?? NaN, 9);
  });
});
