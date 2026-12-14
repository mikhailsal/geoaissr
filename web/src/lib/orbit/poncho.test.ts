import { expect, test } from 'bun:test';
import { Matrix4, Vector3, type Group } from 'three';
import { AVATAR_GESTURES, defaultAvatar } from '../../../../shared/avatar';
import { avatarChoices } from '../../../../shared/avatar-catalog';
import { Animator } from './animator';
import { isMesh } from './hull';
import { createAvatar } from './rig';
import { gestureDuration } from './types';

/** Mark the outer cloth red to distinguish it from the fitted shirt sewn to the sleeves. */
function fabric(chest: Group): Vector3[] {
  const cloth: Vector3[] = [];
  for (const mesh of chest.children) {
    if (!isMesh(mesh)) continue;
    const color = mesh.geometry.getAttribute('color');
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      if (color.getX(i) === 1 && color.getY(i) === 0 && color.getZ(i) === 0)
        cloth.push(new Vector3().fromBufferAttribute(position, i));
    }
  }
  return cloth;
}

/** The narrowest radius of each ring of the actual sleeve, in joint space. */
function rings(joint: Group) {
  const radii = new Map<number, number>();
  for (const mesh of joint.children) {
    if (!isMesh(mesh)) continue;
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const radius = Math.hypot(position.getX(i), position.getZ(i));
      radii.set(y, Math.min(radius, radii.get(y) ?? Infinity));
    }
  }
  return Array.from(radii, ([y, r]) => ({ y, r })).sort((a, b) => a.y - b.y);
}

function sleeveDepth(joint: Group, chest: Group, cloth: Vector3[]) {
  const rows = rings(joint);
  expect(rows.length).toBeGreaterThan(1);
  const inverse = new Matrix4();
  const local = new Vector3();
  return () => {
    inverse.copy(joint.matrixWorld).invert().multiply(chest.matrixWorld);
    let deepest = 0;
    for (const vertex of cloth) {
      const { x, y, z } = local.copy(vertex).applyMatrix4(inverse);
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1];
        const b = rows[i];
        if (!a || !b || y < a.y || y > b.y) continue;
        const radius = a.r + ((b.r - a.r) * (y - a.y)) / (b.y - a.y);
        deepest = Math.max(deepest, radius - Math.hypot(x, z));
        break;
      }
    }
    return deepest;
  };
}

for (const build of avatarChoices.build) {
  test(`the ${build} poncho clears both sleeves at rest and through every gesture`, () => {
    const rig = createAvatar({ ...defaultAvatar(true), build, outfit: 'poncho', color: '#ff0000' });
    try {
      const { chest, arms } = rig.bindings;
      const cloth = fabric(chest);
      expect(cloth.length).toBeGreaterThan(0);
      const sleeves = arms.flatMap(({ upper, lower }) => [
        sleeveDepth(upper, chest, cloth),
        sleeveDepth(lower, chest, cloth),
      ]);
      const animator = new Animator(rig);
      const crossings: Record<string, number[]> = {};
      for (const kind of [null, ...AVATAR_GESTURES]) {
        const gesture = kind ? { kind, at: 0 } : null;
        const duration = kind ? gestureDuration[kind] : 4000;
        const worst = sleeves.map(() => 0);
        for (let i = 0; i <= 32; i++) {
          const now = (duration * i) / 32;
          const state = { gesture, yaw: 0, reduced: false, gazeX: 0, gazeY: 0 };
          animator.pose(state, now, 1 + now / 1000);
          rig.root.updateMatrixWorld(true);
          sleeves.forEach((measure, index) => {
            worst[index] = Math.max(worst[index] ?? 0, measure());
          });
        }
        if (worst.some((depth) => depth > 0)) crossings[kind ?? 'idle'] = worst;
      }
      expect(crossings).toEqual({});
    } finally {
      rig.dispose();
    }
  });
}
