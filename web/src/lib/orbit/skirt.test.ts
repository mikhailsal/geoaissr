import { expect, test } from 'bun:test';
import { createAvatar, type OrbitRig } from '@geoaissr/orbit-rig';
import { Box3, Vector3, type Object3D, type TypedArray } from 'three';
import { defaultAvatar, type AvatarGesture } from '../../../../shared/avatar';
import { isMesh } from './hull';
import { poseRig } from './pose';
import { gestureDuration } from './types';

const still = { yaw: 0, reduced: false, gazeX: 0, gazeY: 0 };

interface Dressed {
  rig: OrbitRig;
  /** The hanging part of the skirt and the coordinates of its cloth, three per point. */
  part: Object3D;
  cloth: TypedArray;
  /** Show one display frame: `kind` pressed at time 0, or the figure standing. */
  show: (kind: AvatarGesture | null, ms: number) => void;
}

/** A figure in a skirt. */
function dressed(bottom: string): Dressed {
  const rig = createAvatar({ ...defaultAvatar(false), bottom });
  const part = rig.bindings.skirt;
  const mesh = part?.children.find(isMesh);
  if (!part || !mesh) throw new Error('The figure wears no skirt');
  const show = (kind: AvatarGesture | null, ms: number): void => {
    const gesture = kind && ms < gestureDuration[kind] ? { kind, at: 0 } : null;
    poseRig(rig, { ...still, gesture }, ms, 5 + ms / 1000);
    rig.root.updateMatrixWorld(true);
  };
  return { rig, part, cloth: mesh.geometry.getAttribute('position').array, show };
}

/** Plays `kind` frame by frame up to a share of its duration. */
function playTo({ show }: Dressed, kind: AvatarGesture, share: number): void {
  for (let ms = 0; ms <= gestureDuration[kind] * share; ms += 1000 / 60) show(kind, ms);
}

/** Every point of the cloth, in the frame of the skirt or in the frame of the stage. */
function clothPoints({ part, cloth }: Dressed, world: boolean): Vector3[] {
  const points: Vector3[] = [];
  for (let i = 0; i < cloth.length; i += 3) {
    const point = new Vector3().fromArray(cloth, i);
    points.push(world ? part.localToWorld(point) : point);
  }
  return points;
}

/** How far a point is from the stretch of a leg between two joints. */
function away(point: Vector3, from: Vector3, to: Vector3): number {
  const along = to.clone().sub(from);
  const share = Math.max(0, Math.min(1, point.clone().sub(from).dot(along) / along.lengthSq()));
  return point.distanceTo(from.clone().addScaledVector(along, share));
}

test('a skirt hangs as it was sewn while the figure stands, and again after a squat', () => {
  const figure = dressed('pleats');
  try {
    const sewn = Array.from(figure.cloth);
    for (let ms = 0; ms < 500; ms += 1000 / 60) figure.show(null, ms);
    expect(Array.from(figure.cloth)).toEqual(sewn);
    playTo(figure, 'squat', 0.5);
    expect(Array.from(figure.cloth)).not.toEqual(sewn);
    for (let ms = gestureDuration.squat * 0.5; ms < gestureDuration.squat + 900; ms += 1000 / 60)
      figure.show('squat', ms);
    expect(Array.from(figure.cloth)).toEqual(sewn);
  } finally {
    figure.rig.dispose();
  }
});

for (const bottom of ['pleats', 'kilt', 'wrapskirt']) {
  test(`in a split the legs lie on the floor and a ${bottom} skirt spreads over it`, () => {
    const figure = dressed(bottom);
    try {
      playTo(figure, 'split', 0.5);
      // The legs carry the figure. A skirt that held it up would leave them in the air.
      const legs = figure.rig.bindings.legs.map(
        (leg) => new Box3().setFromObject(leg.upper, true).min.y,
      );
      expect(Math.max(...legs)).toBeLessThan(0.02);
      const heights = clothPoints(figure, true).map((point) => point.y);
      // A fold of the cloth is all that may dip below the line the skirt rides at.
      expect(Math.min(...heights)).toBeGreaterThan(-0.04);
      expect(Math.min(...heights)).toBeLessThan(0.1);
    } finally {
      figure.rig.dispose();
    }
  });

  test(`in a squat a ${bottom} skirt lies on the thighs instead of letting them through`, () => {
    const figure = dressed(bottom);
    try {
      playTo(figure, 'squat', 0.5);
      const points = clothPoints(figure, false);
      for (const leg of figure.rig.bindings.legs) {
        const hip = leg.upper.position;
        const knee = leg.knee.position.clone().applyMatrix4(leg.upper.matrix);
        // Next to the hip the waist of the skirt is as close to the leg as it is sewn.
        const thigh = hip.clone().lerp(knee, 0.4);
        const gaps = points.map((point) => away(point, thigh, knee));
        expect(Math.min(...gaps)).toBeGreaterThan(0.09);
      }
    } finally {
      figure.rig.dispose();
    }
  });
}
