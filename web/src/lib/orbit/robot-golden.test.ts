import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'bun:test';
import { defaultAvatar, type AvatarAppearance } from '../../../../shared/avatar';
import { addRobotDetails } from './robot';
import { digestLook } from './rig-digest';

// Value: protects=the geometry and colours of the head every bot wears (faceplate, ear shells, antenna);
// fails_when=a number in addRobotDetails or the kit's mesh() handoff changes a vertex, colour or material;
// why_new=the human golden looks and the digest's stand-in decorator never build the robot parts;
// seam=none; no_claim=how the head looks in WebGL (geometry data only, no pixels).
//
// A change that is meant to alter the robot rewrites the fixture:
// `ROBOT_GOLDEN=write bun test web/src/lib/orbit/robot-golden.test.ts`.
const FIXTURE = new URL('./robot-golden.json', import.meta.url);
const OPTIONS = { precision: 1e5, normals: false };

const robot = defaultAvatar(true);
// skin drives the panel and gasket colours, eyeColor the lights; hat and eyewear sit on the head.
const LOOKS: AvatarAppearance[] = [
  robot,
  { ...robot, skin: '#292935', eyeColor: '#bd485c' },
  { ...robot, skin: '#e6dfcb', eyeColor: '#397d84' },
  { ...robot, skin: '#ec813f', eyeColor: '#72b6cc', gear: 'halo', eyewear: 'shades' },
];

const writing = process.env.ROBOT_GOLDEN === 'write';

/** The digest of a look's figure with the robot parts painted from `paint`. */
function digestOf(look: AvatarAppearance, paint = look): string {
  const hash = createHash('sha256');
  digestLook(look, OPTIONS, hash, (head, faceZ) => {
    addRobotDetails(head, paint, faceZ);
  });
  return hash.digest('hex').slice(0, 20);
}

test('the robot head builds the pinned geometry', () => {
  const digests = LOOKS.map((look) => digestOf(look));
  if (writing) {
    writeFileSync(FIXTURE, `${JSON.stringify(digests, null, 2)}\n`);
    return;
  }
  expect(digests).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')) as string[]);
});

test('the robot parts change the digest, and the skin and eye colour reach them', () => {
  const plain = createHash('sha256');
  digestLook(robot, OPTIONS, plain);
  expect(digestOf(robot)).not.toBe(plain.digest('hex').slice(0, 20));
  // The same figure under the parts, so only their own colours differ.
  expect(digestOf(robot, LOOKS[1])).not.toBe(digestOf(robot));
});
