// Value: protects=parts a head decorator adds with kit.mesh are merged into the head's meshes, none left; fails_when=combine skips decorator parts or the decorator runs after the merge;
// why_new=rig-golden's decorator adds no parts and robot.ts is outside the server tsconfig; seam=none; no_claim=robot.ts looks (a stand-in decorator uses the same kit.mesh call)
import { expect, test } from 'bun:test';
import { Mesh, SphereGeometry } from 'three';
import { defaultAvatar } from '../../../../../shared/avatar';
import { createAvatar } from './avatar';
import { mesh } from './kit';
import type { HeadDecorator } from './types';

const addAntenna: HeadDecorator = (head) => {
  const part = mesh(head, new SphereGeometry(1, 8, 6), '#a8f7ff', 'metal');
  part.position.set(0, 1.6, 0);
  part.scale.setScalar(0.1);
};

function headMeshes(decorate?: HeadDecorator): { vertices: number; unmerged: number } {
  const rig = createAvatar(defaultAvatar(true), decorate);
  try {
    let vertices = 0;
    let unmerged = 0;
    rig.bindings.head.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const geometry = (node as Mesh).geometry;
      vertices += geometry.getAttribute('position').count;
      if (!geometry.hasAttribute('color')) unmerged++;
    });
    return { vertices, unmerged };
  } finally {
    rig.dispose();
  }
}

test('a part added by a head decorator is merged into the head with the rest', () => {
  const plain = headMeshes();
  const decorated = headMeshes(addAntenna);
  expect(decorated.vertices).toBeGreaterThan(plain.vertices);
  expect(decorated.unmerged).toBe(0);
  expect(plain.unmerged).toBe(0);
});
