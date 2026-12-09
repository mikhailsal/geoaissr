import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { digestLook, goldenLooks } from './rig-digest';

/**
 * The geometry of the character rig, pinned. Each look in `rig-golden.json` has a digest of
 * the joint tree, vertices, colours, triangles and materials that `createAvatar` builds for it.
 * Two rounds of looks wear every option of every slot twice, in different combinations.
 *
 * A change that is meant to alter a model rewrites the file:
 * `RIG_GOLDEN=write bun test web/src/lib/orbit/rig-golden.test.ts`.
 */
const FIXTURE = new URL('./rig-golden.json', import.meta.url);
const ROUNDS = 2;
const PARTS = 4;
const OPTIONS = { precision: 1e5, normals: false };

const looks = goldenLooks(ROUNDS);
const writing = process.env.RIG_GOLDEN === 'write';
const golden = writing ? [] : (JSON.parse(readFileSync(FIXTURE, 'utf8')) as string[]);
const written: string[] = [];

test('the golden fixture lists every look', () => {
  if (!writing) expect(golden.length).toBe(looks.length);
});

for (let part = 0; part < PARTS; part++) {
  test(`the rig builds the pinned geometry, looks part ${String(part + 1)} of ${String(PARTS)}`, () => {
    for (let i = part; i < looks.length; i += PARTS) {
      const look = looks[i];
      if (!look) continue;
      const hash = createHash('sha256');
      digestLook(look, OPTIONS, hash);
      const digest = hash.digest('hex').slice(0, 20);
      written[i] = digest;
      if (!writing && digest !== golden[i]) {
        throw new Error(`Look ${String(i)} builds other geometry: ${JSON.stringify(look)}`);
      }
    }
    if (writing && part === PARTS - 1)
      writeFileSync(FIXTURE, `${JSON.stringify(written, null, 2)}\n`);
  });
}
