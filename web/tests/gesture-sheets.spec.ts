import { expect, test, type Page } from '@playwright/test';
import { OrthographicCamera, Vector3 } from 'three';
import { AVATAR_GESTURES, defaultAvatar, type AvatarGesture } from '../../shared/avatar';
import { frameCamera, measureStunts } from '../src/lib/orbit/framing';
import { buildRig } from '../src/lib/orbit/painter';
import { poseRig } from '../src/lib/orbit/pose';
import { PALM } from '../src/lib/orbit/reach';
import { Rasterizer, type OrbitRig } from '../src/lib/orbit/rig';
import { capture } from './results-screens';

// Milliseconds after the press, including the animator's follow-through.
const moments: Record<AvatarGesture, [number, number, number]> = {
  gg: [176, 560, 928],
  laugh: [192, 608, 992],
  cheer: [320, 560, 800],
  wave: [480, 800, 1104],
  think: [160, 704, 2480],
  joy: [176, 640, 1040],
  cool: [160, 640, 2208],
  spin: [144, 368, 592],
  jump: [192, 464, 768],
  flip: [320, 656, 976],
  kick: [256, 608, 880],
  split: [400, 1328, 2304],
  dance: [496, 976, 1472],
  clap: [656, 736, 816],
  box: [256, 768, 1856],
  squat: [336, 672, 1024],
  jacks: [400, 784, 1152],
  prisyadka: [432, 960, 1440],
};

function focus(camera: OrthographicCamera, rig: OrbitRig): void {
  const center = new Vector3();
  for (const arm of rig.bindings.arms) center.add(arm.wrist.localToWorld(PALM.clone()));
  center.multiplyScalar(0.5);
  camera.position.copy(center).add(new Vector3(3, 1.6, 5));
  camera.lookAt(center);
  camera.zoom = (camera.right - camera.left) / 1.12;
  camera.updateProjectionMatrix();
}

interface Tile {
  label: string;
  pixels: string;
}

function row(kind: AvatarGesture, robot: boolean, width: number, height: number): Tile[] {
  const state = {
    appearance: defaultAvatar(robot),
    visible: true,
    reduced: false,
    yaw: 0,
    gazeX: 0,
    gazeY: 0,
    width,
    height,
    gesture: { kind, at: 0 },
  };
  const model = buildRig(state);
  const { rig } = model;
  try {
    const camera = new OrthographicCamera();
    const raster = new Rasterizer();
    raster.setSize(width, height);
    measureStunts(rig, model, state.gesture);
    const frames: Tile[] = [];
    poseRig(rig, { ...state, gesture: null }, -16, -1);
    for (let ms = 0; ms <= moments[kind][2]; ms += 16) {
      const pose = poseRig(rig, state, ms, ms / 1000);
      if (!moments[kind].includes(ms)) continue;
      frameCamera(camera, model, width / height, pose);
      if (width > height) focus(camera, rig);
      const pixels = Buffer.from(raster.render(rig.root, camera)).toString('base64');
      frames.push({ label: `${kind} · ${robot ? 'robot' : 'human'} · ${ms} ms`, pixels });
    }
    expect(new Set(frames.map((tile) => tile.pixels)).size).toBe(3);
    return frames;
  } finally {
    rig.dispose();
  }
}

async function sheet(page: Page, kinds: AvatarGesture[], close = false): Promise<void> {
  const width = close ? 384 : 192;
  const height = close ? 304 : 256;
  const tiles = kinds.flatMap((kind) =>
    [false, true].flatMap((robot) => row(kind, robot, width, height)),
  );
  const columns = close ? 3 : 6;
  await page.setViewportSize({
    width: columns * width,
    height: (tiles.length / columns) * (height + 24),
  });
  await page.evaluate(
    ({ tiles, width, height, columns }) => {
      document.body.style.cssText = `margin:0;background:#353745;color:white;text-align:center;
        font:14px/24px sans-serif;display:grid;grid-template-columns:repeat(${columns},1fr)`;
      for (const { label, pixels } of tiles) {
        const cell = document.createElement('div');
        cell.textContent = label;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.style.display = 'block';
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Missing gesture canvas');
        const bytes = Uint8ClampedArray.from(atob(pixels), (c) => c.charCodeAt(0));
        ctx.putImageData(new ImageData(bytes, width, height), 0, 0);
        cell.append(canvas);
        document.body.append(cell);
      }
    },
    { tiles, width, height, columns },
  );
}

for (let i = 0; i < AVATAR_GESTURES.length; i += 3) {
  const kinds = AVATAR_GESTURES.slice(i, i + 3);
  const name = `gestures-${kinds.join('-')}`;
  test(name, async ({ page }) => {
    await sheet(page, kinds);
    await capture(page, name);
  });
}

test('applause from above the shoulder', async ({ page }) => {
  await sheet(page, ['clap'], true);
  await capture(page, 'gestures-clap-detail');
});
