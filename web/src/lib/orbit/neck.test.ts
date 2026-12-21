import { expect, test } from 'bun:test';
import { Color } from 'three';
import { defaultAvatar } from '../../../../shared/avatar';
import { isMesh } from './hull';
import { createAvatar } from './rig';

// Sample both sides of the neck above the zipped collar in chest space.
// The combiner bakes the paint into vertex colors, before either renderer lights it.
function neckRed(hair: 'longwaves' | 'swoop', beard: 'full' | 'none'): number[] {
  const human = defaultAvatar(false);
  const rig = createAvatar({ ...human, hair, beard, outfit: 'tech', gear: 'beanie' });
  try {
    const samples: number[] = [];
    for (const mesh of rig.bindings.chest.children.filter(isMesh)) {
      const position = mesh.geometry.getAttribute('position');
      const color = mesh.geometry.getAttribute('color');
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        const x = Math.abs(position.getX(i));
        if (y > 1 && y < 1.05 && x > 0.14 && x < 0.18 && Math.abs(position.getZ(i)) < 0.04) {
          samples.push(color.getX(i));
        }
      }
    }
    expect(samples.length).toBeGreaterThanOrEqual(2);
    return samples;
  } finally {
    rig.dispose();
  }
}

test('only the overlapping beard and long hair darken the exposed neck', () => {
  const skin = new Color(defaultAvatar(false).skin).r;
  for (const red of neckRed('longwaves', 'full')) expect(red).toBeLessThan(skin / 2);
  for (const red of neckRed('longwaves', 'none')) expect(red).toBeCloseTo(skin);
  for (const red of neckRed('swoop', 'full')) expect(red).toBeCloseTo(skin);
});
