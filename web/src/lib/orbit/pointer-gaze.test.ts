import { expect, test } from 'bun:test';
import { defaultAvatar } from '../../../../shared/avatar';
import { poseRig } from './pose';
import { createAvatar } from './rig';

test('gaze turns the neck toward the pointer while the body keeps its chosen yaw', () => {
  function neck(gazeX: number, gazeY: number) {
    const rig = createAvatar(defaultAvatar(false));
    try {
      const state = { gesture: null, yaw: 1.2, reduced: false, gazeX, gazeY };
      for (let frame = 0; frame < 40; frame++) {
        poseRig(rig, state, (frame * 1000) / 60, frame / 60);
      }
      expect(rig.root.rotation.y).toBe(1.2);
      const { x, y } = rig.bindings.head.rotation;
      return { x, y };
    } finally {
      rig.dispose();
    }
  }

  const leftDown = neck(-1, -1);
  const rightUp = neck(1, 1);
  expect(rightUp.y - leftDown.y).toBeGreaterThan(0.3);
  expect(leftDown.x - rightUp.x).toBeGreaterThan(0.1);
});
