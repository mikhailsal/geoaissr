import { expect, test } from '@playwright/test';
import { OrthographicCamera, Vector3 } from 'three';
import { defaultAvatar } from '../../shared/avatar';
import { frameCamera } from '../src/lib/orbit/framing';
import { buildRig } from '../src/lib/orbit/painter';
import { poseRig } from '../src/lib/orbit/pose';
import { Rasterizer } from '../src/lib/orbit/rig';
import type { StageState } from '../src/lib/orbit/types';
import { capture } from './results-screens';

const state: StageState = {
  appearance: {
    ...defaultAvatar(false),
    gear: 'beanie',
    gearColor: '#252638',
    hair: 'longwaves',
    hairColor: '#221817',
    beard: 'full',
    outfit: 'tech',
    color: '#292937',
  },
  width: 208,
  height: 320,
  yaw: 0,
  gazeX: 0,
  gazeY: 0,
  visible: true,
  reduced: false,
  gesture: null,
};

function portrait(yaw: number, wave: boolean, side = 0, robot = false): string {
  const appearance = robot ? defaultAvatar(true) : state.appearance;
  const model = buildRig({ ...state, appearance });
  try {
    const camera = new OrthographicCamera();
    const raster = new Rasterizer();
    raster.setSize(state.width, state.height);
    const gesture = wave ? { kind: 'wave' as const, at: 0 } : null;
    const time = side ? 1250 : 900;
    const pose = poseRig(model.rig, { ...state, yaw, gesture }, time, time / 1000);
    frameCamera(camera, model, state.width / state.height, pose);
    if (side) {
      const arm = model.rig.bindings.arms.find((a) => a.s === side);
      if (!arm) throw new Error('Missing arm for close-up');
      const center = arm.wrist.localToWorld(new Vector3(0, -0.11, 0));
      camera.position.copy(center);
      camera.position.z += 5;
      camera.lookAt(center);
      camera.zoom = (camera.right - camera.left) / 0.52;
      camera.updateProjectionMatrix();
    }
    return Buffer.from(raster.render(model.rig.root, camera)).toString('base64');
  } finally {
    model.rig.dispose();
  }
}

test('long hair, beard and zipped collar at rest and mid-wave', async ({ page }) => {
  const frames = [-0.4, 0, 0.4].map((yaw) => portrait(yaw, false));
  frames.push(portrait(0, true));
  expect(new Set(frames).size).toBe(frames.length);
  // One row per figure: neutral stance, hanging hand, wave and raised palm.
  for (const robot of [false, true]) {
    frames.push(portrait(0, false, 0, robot), portrait(0, false, -1, robot));
    frames.push(portrait(0, true, 0, robot), portrait(0, true, 1, robot));
  }
  await page.setViewportSize({ width: 864, height: 1000 });
  await page.evaluate(
    ({ frames, width, height }) => {
      document.body.style.background = '#353745';
      for (const frame of frames) {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const bytes = Uint8ClampedArray.from(atob(frame), (c) => c.charCodeAt(0));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('No canvas for avatar evidence');
        ctx.putImageData(new ImageData(bytes, width, height), 0, 0);
        document.body.append(canvas);
      }
    },
    { frames, width: state.width, height: state.height },
  );
  await capture(page, 'avatar-details');
});
