import { expect, test } from 'bun:test';
import {
  BufferAttribute,
  DoubleSide,
  FrontSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Vector3,
} from 'three';
import { AVATAR_GESTURES, defaultAvatar } from '../../../../shared/avatar';
import { avatarChoices } from '../../../../shared/avatar-catalog';
import { Animator } from './animator';
import { frameCamera, measureRig } from './framing';
import { isMesh } from './hull';
import { Poncho } from './poncho';
import { PALM, Reach } from './reach';
import { createAvatar, Rasterizer } from './rig';
import { gestureDuration } from './types';

/** The outer radius of each ring of the actual sleeve, in joint space. */
function rings(joint: Group) {
  const radii = new Map<number, number>();
  for (const mesh of joint.children) {
    if (!isMesh(mesh)) continue;
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const radius = Math.hypot(position.getX(i), position.getZ(i));
      radii.set(y, Math.max(radius, radii.get(y) ?? 0));
    }
  }
  return Array.from(radii, ([y, r]) => ({ y, r })).sort((a, b) => a.y - b.y);
}

function sleeveDepth(joint: Group, chest: Group, cloth: BufferAttribute) {
  const rows = rings(joint);
  expect(rows.length).toBeGreaterThan(1);
  const low = rows.at(0)?.y ?? 0;
  const high = rows.at(-1)?.y ?? 0;
  const inverse = new Matrix4();
  const local = new Vector3();
  return () => {
    inverse.copy(joint.matrixWorld).invert().multiply(chest.matrixWorld);
    let deepest = 0;
    for (let j = 0; j < cloth.count; j++) {
      const { x, y, z } = local.fromBufferAttribute(cloth, j).applyMatrix4(inverse);
      if (y < low || y > high) continue;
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
    const rig = createAvatar({ ...defaultAvatar(true), build, outfit: 'poncho' });
    try {
      const { chest, arms } = rig.bindings;
      const mesh = rig.bindings.poncho?.children.find(isMesh);
      if (!mesh) throw new Error('Missing poncho cloth');
      const cloth = mesh.geometry.getAttribute('position') as BufferAttribute;
      expect(cloth.count).toBeGreaterThan(0);
      const index = mesh.geometry.index;
      if (!index) throw new Error('Missing poncho triangles');
      const centers = new BufferAttribute(new Float32Array(index.count), 3);
      const sleeves = arms.flatMap(({ upper, lower }) => [
        sleeveDepth(upper, chest, cloth),
        sleeveDepth(lower, chest, cloth),
      ]);
      const interiors = arms.flatMap(({ upper, lower }) => [
        sleeveDepth(upper, chest, centers),
        sleeveDepth(lower, chest, centers),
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
          // Triangle centers can cut through a sleeve even when every vertex clears it.
          for (let k = 0; k < index.count; k += 3) {
            const a = index.getX(k),
              b = index.getX(k + 1),
              c = index.getX(k + 2);
            centers.setXYZ(
              k / 3,
              (cloth.getX(a) + cloth.getX(b) + cloth.getX(c)) / 3,
              (cloth.getY(a) + cloth.getY(b) + cloth.getY(c)) / 3,
              (cloth.getZ(a) + cloth.getZ(b) + cloth.getZ(c)) / 3,
            );
          }
          sleeves.forEach((measure, index) => {
            worst[index] = Math.max(worst[index] ?? 0, measure(), interiors[index]?.() ?? 0);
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

// Value: protects=renderer uploads after cloth moves; fails_when=either buffer stays stale;
// why_new=CPU arrays can change without notifying the renderer; seam=none; no_claim=display FPS.
test('the poncho recovers its resting shape after a cross-body gesture', () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  try {
    const mesh = rig.bindings.poncho?.children.find(isMesh);
    if (!mesh) throw new Error('Missing poncho cloth');
    const cloth = mesh.geometry.getAttribute('position') as BufferAttribute;
    const animator = new Animator(rig);
    const rest = { gesture: null, yaw: 0, reduced: true, gazeX: 0, gazeY: 0 };
    animator.pose(rest, 0, 0);
    const normals = mesh.geometry.getAttribute('normal') as BufferAttribute;
    const positionVersion = cloth.version;
    const normalVersion = normals.version;
    const initialNormals = normals.array.slice();
    const initial = cloth.array.slice();
    animator.pose({ ...rest, gesture: { kind: 'think', at: 0 } }, 100, 0.1);
    expect(cloth.array).not.toEqual(initial);
    expect(normals.array).not.toEqual(initialNormals);
    expect(cloth.version).toBeGreaterThan(positionVersion);
    expect(normals.version).toBeGreaterThan(normalVersion);
    animator.pose(rest, 2000, 2);
    expect(cloth.array).toEqual(initial);
    expect(normals.array).toEqual(initialNormals);
  } finally {
    rig.dispose();
  }
});

test('partial poncho updates match a full normal rebuild through idle motion and gestures', () => {
  const rig = createAvatar({ ...defaultAvatar(false), outfit: 'poncho' });
  try {
    const mesh = rig.bindings.poncho?.children.find(isMesh);
    if (!mesh) throw new Error('Missing poncho cloth');
    const positions = mesh.geometry.getAttribute('position');
    const normals = mesh.geometry.getAttribute('normal');
    const reference = mesh.geometry.clone();
    reference.setAttribute('position', positions);
    const expected = reference.getAttribute('normal');
    const first = new Map<string, number>();
    const seams: [number, number][] = [];
    const left = new Vector3();
    const right = new Vector3();
    // Find the wrapped edges before any sleeve presses into the cloth.
    for (let i = 0; i < positions.count; i++) {
      const key = left
        .fromBufferAttribute(positions, i)
        .toArray()
        .map((v) => Math.round(v * 1e6))
        .join(',');
      const other = first.get(key);
      if (other === undefined) first.set(key, i);
      else seams.push([other, i]);
    }
    const animator = new Animator(rig);
    let seconds = 0;
    for (const kind of [null, ...AVATAR_GESTURES, null]) {
      const gesture = kind ? { kind, at: 0 } : null;
      for (const fraction of [0.25, 0.5, 0.75]) {
        seconds += kind ? 0.4 : 1 / 60;
        const now = kind ? fraction * gestureDuration[kind] : 0;
        animator.pose({ gesture, yaw: 0, reduced: false, gazeX: 0, gazeY: 0 }, now, seconds);
        reference.computeVertexNormals();
        for (const [a, b] of seams) {
          left
            .fromBufferAttribute(expected, a)
            .add(right.fromBufferAttribute(expected, b))
            .normalize();
          expected.setXYZ(a, left.x, left.y, left.z);
          expected.setXYZ(b, left.x, left.y, left.z);
        }
        expect(normals.array).toEqual(expected.array);
      }
    }
    reference.dispose();
  } finally {
    rig.dispose();
  }
});

// Value: protects=initial shading without sleeve contact; fails_when=the first frame skips normals;
// why_new=an unchanged pose after setup can reuse normals; seam=none; no_claim=GPU timing.
test('identical sleeve positions leave both poncho buffers untouched', () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  try {
    const { poncho, arms } = rig.bindings;
    const mesh = poncho?.children.find(isMesh);
    if (!poncho || !mesh) throw new Error('Missing poncho cloth');
    const cloth = new Poncho(poncho);
    const positions = mesh.geometry.getAttribute('position') as BufferAttribute;
    const normals = mesh.geometry.getAttribute('normal') as BufferAttribute;
    const initialVersion = normals.version;
    cloth.drape([]);
    expect(normals.version).toBeGreaterThan(initialVersion);
    cloth.drape(arms);
    const versions = [positions.version, normals.version];
    cloth.drape(arms);
    expect([positions.version, normals.version]).toEqual(versions);
  } finally {
    rig.dispose();
  }
});

// Value: protects=missing cloth diagnostics; fails_when=an empty layer is silently accepted;
// why_new=normal rigs always supply a mesh; seam=none; no_claim=other malformed geometry.
test('an empty poncho layer reports the missing cloth', () => {
  expect(() => new Poncho(new Group())).toThrow('Missing poncho cloth');
});

// Value: protects=missing triangle diagnostics; fails_when=non-indexed cloth is accepted;
// why_new=the empty layer fails before this guard; seam=none; no_claim=other invalid attributes.
test('a poncho mesh without an index reports missing triangles', () => {
  const layer = new Group();
  layer.add(new Mesh());
  expect(() => new Poncho(layer)).toThrow('Missing poncho triangles');
});

// Value: protects=palm clearance at the hem; fails_when=only the fitted shirt guides the palm;
// why_new=sleeve checks stop at the wrist; seam=none; no_claim=all possible hand positions.
test('the palm clears the outer poncho rather than resting against the shirt', () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  try {
    const { poncho, ...shirt } = rig.bindings;
    const arm = shirt.arms.find(({ s }) => s > 0);
    if (!arm || !poncho) throw new Error('Missing arm or poncho');
    const pose = {
      ax: 0.235,
      ay: 0,
      az: -0.32,
      ex: -1.1,
      ey: 0,
      ez: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      fist: 0,
      thumb: 0,
    };
    function radius(wrist: Group): number {
      const palm = shirt.chest.worldToLocal(wrist.localToWorld(PALM.clone()));
      return Math.hypot(palm.x, palm.z);
    }
    const bare = new Reach(shirt);
    const dressed = new Reach(rig.bindings);
    bare.prepare();
    dressed.prepare();
    // Sweep across the hem: both outlines agree beyond it, then the fabric
    // must move the palm farther out than the fitted shirt alone.
    let displacement = 0;
    for (let i = 0; i <= 24; i++) {
      pose.az = -0.05 * i;
      bare.place(arm, pose);
      const withoutLayer = radius(arm.wrist);
      dressed.place(arm, pose);
      displacement = Math.max(displacement, radius(arm.wrist) - withoutLayer);
    }
    expect(displacement).toBeGreaterThan(0.02);
  } finally {
    rig.dispose();
  }
});

// Value: protects=shoulder stripe visibility; fails_when=the lining covers the band;
// why_new=sleeve clearance cannot detect hidden trim; seam=none; no_claim=full occlusion testing.
test('the raised arm leaves the front shoulder band outside the lining', () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  try {
    const { chest, poncho } = rig.bindings;
    const cloth = poncho?.children.find(isMesh);
    const shirt = chest.children.find(isMesh);
    if (!cloth || !shirt) throw new Error('Missing poncho or lining');
    const state = {
      gesture: { kind: 'wave' as const, at: 0 },
      yaw: 0,
      reduced: false,
      gazeX: 0,
      gazeY: 0,
    };
    new Animator(rig).pose(state, gestureDuration.wave * 0.4, 1);
    // Probe the leading edge of the first shoulder stripe, 60 degrees from the front.
    const p = new Vector3().fromBufferAttribute(
      cloth.geometry.getAttribute('position'),
      19 * 97 + 16,
    );
    const outside = p.clone().addScaledVector(new Vector3(p.x, 0, p.z).normalize(), 0.2);
    rig.root.updateMatrixWorld(true);
    chest.localToWorld(outside);
    chest.localToWorld(p);
    const ray = new Raycaster(outside, p.clone().sub(outside).normalize());
    const hit = ray.intersectObject(shirt, false)[0];
    if (!hit) throw new Error('The shoulder probe missed the lining');
    expect(hit.distance).toBeGreaterThan(outside.distanceTo(p));
  } finally {
    rig.dispose();
  }
});

test('the far poncho panel fills the gap by the arm when turned at rest and mid-wave', () => {
  const rig = createAvatar({ ...defaultAvatar(true), outfit: 'poncho' });
  try {
    const { chest, poncho } = rig.bindings;
    const panel = poncho?.children.find(isMesh);
    const indices = panel?.geometry.index?.array;
    if (!indices) throw new Error('Missing poncho triangles');
    const cloth = panel.material;
    const shirt = chest.children.find(isMesh)?.material;
    if (!(cloth instanceof MeshStandardMaterial) || !(shirt instanceof MeshStandardMaterial))
      throw new Error('Missing poncho or lining material');
    expect(poncho?.children.filter(isMesh)).toHaveLength(1);
    expect(cloth.side).toBe(DoubleSide);
    expect(shirt.side).toBe(FrontSide);

    const camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
    frameCamera(camera, measureRig(rig), 208 / 320);
    const raster = new Rasterizer();
    raster.setSize(208, 320);
    const animator = new Animator(rig);
    for (const gesture of [null, { kind: 'wave' as const, at: 0 }]) {
      for (const degrees of [-150, -45, 45, 150]) {
        const yaw = (degrees * Math.PI) / 180;
        animator.pose({ gesture, yaw, reduced: true, gazeX: 0, gazeY: 0 }, 1000, 1);
        const dressed = raster.render(rig.root, camera).slice();
        // Reproduce the original hole with the same pose, lighting and camera.
        cloth.side = FrontSide;
        const open = raster.render(rig.root, camera).slice();
        // Reverse the winding to draw only the inside with ordinary front-face culling.
        indices.reverse();
        const inside = raster.render(rig.root, camera);
        indices.reverse();
        cloth.side = DoubleSide;
        let gap = 0;
        let missing = 0;
        for (let i = 3; i < dressed.length; i += 4) {
          if (open[i] === 0 && inside[i] === 255) gap++;
          if (dressed[i] !== Math.max(open[i] ?? 0, inside[i] ?? 0)) missing++;
        }
        expect(gap).toBeGreaterThan(0);
        expect(missing).toBe(0);
      }
    }
  } finally {
    rig.dispose();
  }
});
