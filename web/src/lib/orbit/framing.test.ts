import { expect, test } from 'bun:test';
import { createAvatar, Rasterizer } from './rig';
import { OrthographicCamera, Vector3, type Mesh } from 'three';
import {
  defaultAvatar,
  type AvatarAppearance,
  type AvatarGesture,
} from '../../../../shared/avatar';
import { avatarChoices } from '../../../../shared/avatar-catalog';
import presets from '../../../../shared/avatar-presets.json';
import { frameCamera, measureRig, measureStunts } from './framing';
import { poseRig } from './pose';
import { motionEnd, nextMotion } from './timeline';
import type { OrbitGesture } from './types';

const width = 108;
const height = 160;

function look(presetId: string) {
  const preset = presets.find(({ id }) => id === presetId);
  if (!preset) throw new Error('Missing preset ' + presetId);
  return { ...defaultAvatar(false), ...preset.changes };
}

/**
 * Plays presses of one gesture in a narrow stage card at 60 frames a second, draws every
 * `every`-th frame, and returns the widest camera span used. No drawn frame may touch the
 * edge of the card.
 */
function playInCard(presetId: string, gesture: AvatarGesture, presses: number[], every: number) {
  const rig = createAvatar(look(presetId));
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  const raster = new Rasterizer();
  try {
    const frame = measureRig(rig);
    frameCamera(camera, frame, width / height);
    const standing = camera.top - camera.bottom;
    let widest = standing;
    let motion: OrbitGesture | null = null;
    for (const at of presses) motion = nextMotion(motion, gesture, at);
    if (!motion) throw new Error('No presses');
    measureStunts(rig, frame, motion);
    raster.setSize(width, height);
    const end = motionEnd(motion) + 250;
    for (let now = 0, step = 0; now <= end; now += 1000 / 60, step++) {
      let performed: OrbitGesture | null = null;
      for (const at of presses) if (at <= now) performed = nextMotion(performed, gesture, at);
      const state = { gesture: performed, yaw: 0.3, reduced: false, gazeX: 0, gazeY: 0 };
      frameCamera(camera, frame, width / height, poseRig(rig, state, now, 3 + now / 1000));
      widest = Math.max(widest, camera.top - camera.bottom);
      if (step % every) continue;
      const pixels = raster.render(rig.root, camera);
      let painted = 0;
      let clipped = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if ((pixels[(y * width + x) * 4 + 3] ?? 0) < 128) continue;
          painted++;
          if (x === 0 || y === 0 || x === width - 1 || y === height - 1) clipped++;
        }
      }
      expect(painted).toBeGreaterThan(1000);
      expect(clipped).toBe(0);
    }
    return { standing, widest, frame };
  } finally {
    rig.dispose();
  }
}

for (const [presetId, gesture] of [
  ['moss', 'joy'],
  ['rodeo', 'cheer'],
  ['rodeo', 'dance'],
  ['astral', 'split'],
  ['rodeo', 'clap'],
  ['moss', 'box'],
  ['astral', 'box'],
  ['rodeo', 'prisyadka'],
] as const) {
  test(`a narrow stage card contains the full ${presetId} ${gesture} animation`, () => {
    const { standing, widest } = playInCard(presetId, gesture, [0], 5);
    // A standing gesture never moves the camera.
    expect(widest).toBe(standing);
  });
}

for (const [presetId, gesture, every] of [
  ['orbit', 'jump', 3],
  ['astral', 'flip', 4],
  ['moss', 'flip', 4],
  ['rodeo', 'kick', 4],
  ['astral', 'kick', 4],
  ['astral', 'squat', 4],
  ['rodeo', 'jacks', 3],
] as const) {
  test(`a narrow stage card contains the whole ${presetId} ${gesture}`, () => {
    const { standing, widest } = playInCard(presetId, gesture, [0], every);
    // The camera pulls back only as far as the stunt needs, and never moves in.
    expect(widest).toBeLessThan(standing * 1.35);
  });
}

test('a stunt repeated mid-air stays in the card, and the camera returns afterwards', () => {
  const { standing, widest, frame } = playInCard('relay', 'flip', [0, 500, 900], 5);
  expect(widest).toBeGreaterThan(standing * 1.05);
  const rig = createAvatar(look('relay'));
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  try {
    const rest = { gesture: null, yaw: 0, reduced: false, gazeX: 0, gazeY: 0 };
    frameCamera(camera, frame, width / height, poseRig(rig, rest, 0, 1));
    expect(camera.top - camera.bottom).toBe(standing);
  } finally {
    rig.dispose();
  }
});

test('the standing frame keeps the size the lobby is laid out around', () => {
  // Sizes of the 0.4.9 release for the default look and the tallest preset.
  for (const [presetId, size] of [
    ['orbit', [3.3990097170579023, 3.7336672871522367]],
    ['astral', [3.3196260492711294, 4.849313379340605]],
  ] as const) {
    const rig = createAvatar(look(presetId));
    try {
      const frame = measureRig(rig);
      expect(frame.width).toBeCloseTo(size[0], 6);
      expect(frame.height).toBeCloseTo(size[1], 6);
      expect(frame.stunts).toEqual({});
    } finally {
      rig.dispose();
    }
  }
});

/** Height of the eyebrows above the foot of the card, in pixels. */
function browHeight(avatar: AvatarAppearance, cardWidth: number, cardHeight: number): number {
  const rig = createAvatar(avatar);
  const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  try {
    frameCamera(camera, measureRig(rig), cardWidth / cardHeight);
    camera.updateMatrixWorld(true);
    rig.root.updateMatrixWorld(true);
    let top = -1;
    const point = new Vector3();
    for (const brow of rig.bindings.brows) {
      brow.traverse((part) => {
        const positions = (part as Partial<Mesh>).geometry?.getAttribute('position');
        for (let i = 0; positions && i < positions.count; i++) {
          point.fromBufferAttribute(positions, i).applyMatrix4(part.matrixWorld).project(camera);
          top = Math.max(top, point.y);
        }
      });
    }
    return ((top + 1) / 2) * cardHeight;
  } finally {
    rig.dispose();
  }
}

test('the ready bubble of the lobby clears the eyebrows of every build and face', () => {
  const looks = avatarChoices.build.flatMap((build) =>
    avatarChoices.faceShape.map((faceShape) => ({ ...defaultAvatar(false), build, faceShape })),
  );
  // The lowest edge of `.readiness` in LobbyPerformer.svelte.
  const bubble = (cardWidth: number, cardHeight: number) => 0.05 * cardHeight + 1.2 * cardWidth;
  for (const [cardWidth, cardHeight] of [
    [112, 400],
    [174, 520],
    [240, 400],
  ] as const) {
    const highest = Math.max(
      ...[...looks, look('silk')].map((avatar) => browHeight(avatar, cardWidth, cardHeight)),
    );
    expect(highest).toBeGreaterThan(cardHeight * 0.2);
    expect(highest).toBeLessThan(bubble(cardWidth, cardHeight) - 4);
  }
});
