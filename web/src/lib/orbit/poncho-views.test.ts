import { test } from 'bun:test';
import sharp from 'sharp';
import { OrthographicCamera } from 'three';
import { defaultAvatar } from '../../../../shared/avatar';
import { createAvatar, Rasterizer } from './rig';
import { poseRig } from './pose';
import { gestureDuration } from './types';

test('draw poncho review frames', async () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  const camera = new OrthographicCamera(-0.87, 0.87, 0.65, -0.65, 0.1, 30);
  const raster = new Rasterizer();
  raster.setSize(320, 240);
  let seconds = 0;
  try {
    for (const [kind, yaw] of [
      [null, 0],
      [null, -0.95],
      [null, 2.95],
      ['wave', 0.3],
      ['jacks', 0],
      ['think', 0],
      ['clap', 0],
      ['cool', -0.3],
      ['wave', -1.1],
    ] as const) {
      const gesture = kind ? { kind, at: 0 } : null;
      const now = kind ? gestureDuration[kind] * 0.4 : 0;
      poseRig(rig, { gesture, yaw, reduced: false, gazeX: 0, gazeY: 0 }, now, ++seconds);
      rig.root.updateMatrixWorld(true);
      const y = (rig.bindings.chest.matrixWorld.elements[13] ?? 0) + 0.42;
      camera.position.set(0, y + 1.03, 9.3);
      camera.lookAt(0, y, 0);
      const image = await sharp(raster.render(rig.root, camera), {
        raw: { width: 320, height: 240, channels: 4 },
      })
        .flatten({ background: '#25243d' })
        .png({ palette: true, colors: 128 })
        .toBuffer();
      console.log('PonchoView:', image.toString('base64'));
    }
  } finally {
    rig.dispose();
  }
});
