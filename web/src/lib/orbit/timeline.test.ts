import { expect, test } from 'bun:test';
import { nextSpin } from './spin';
import {
  motionEnd,
  nextMotion,
  sampleMotion,
  showing,
  splitFades,
  withoutTurning,
} from './timeline';
import { gestureDuration, type OrbitGesture } from './types';

const T = 100_000;
const weights = (g: OrbitGesture, now: number): Record<string, number> =>
  Object.fromEntries(sampleMotion(g, now).layers.map((layer) => [layer.kind, layer.weight]));
const kinds = (g: OrbitGesture, now: number): string[] =>
  sampleMotion(g, now).layers.map((layer) => layer.kind);

test('an emote pressed again goes on instead of starting over', () => {
  const first = nextMotion(null, 'wave', T);
  const again = nextMotion(first, 'wave', T + 1200);
  // The press changes nothing on screen: same strength, same place in the wave's rhythm.
  expect(sampleMotion(again, T + 1200).layers).toEqual(sampleMotion(first, T + 1200).layers);
  expect(sampleMotion(again, T + 1300).layers[0]).toMatchObject({ weight: 1, ms: 1300 });
  expect(motionEnd(again)).toBe(T + 1200 + gestureDuration.wave);
  // Without the second press the wave would already be over here.
  expect(weights(again, T + gestureDuration.wave + 300)).toEqual({ wave: 1 });
});

test('an emote pressed while it fades grows back from where it is', () => {
  const first = nextMotion(null, 'gg', T);
  const press = T + gestureDuration.gg - 150;
  const before = weights(first, press).gg ?? 0;
  expect(before).toBeGreaterThan(0.05);
  expect(before).toBeLessThan(0.95);
  const again = nextMotion(first, 'gg', press);
  expect(weights(again, press).gg).toBeCloseTo(before, 9);
  expect(weights(again, press + 60).gg).toBeGreaterThan(before);
  expect(weights(again, press + 400)).toEqual({ gg: 1 });
});

test('another emote takes over in a cross-fade', () => {
  const wave = nextMotion(null, 'wave', T);
  const cheer = nextMotion(wave, 'cheer', T + 1000);
  expect(cheer).toMatchObject({ kind: 'cheer', at: T + 1000, from: { kind: 'wave', at: T } });
  expect(weights(cheer, T + 1000)).toEqual({ wave: 1, cheer: 0 });
  const middle = weights(cheer, T + 1120);
  expect(middle.wave).toBeCloseTo(0.5, 9);
  expect(middle.cheer).toBeGreaterThan(0);
  expect(kinds(cheer, T + 1300)).toEqual(['cheer']);
  // A third emote during the cross-fade follows the newest one only.
  expect(nextMotion(cheer, 'joy', T + 1100).from).toEqual({ kind: 'cheer', at: T + 1000 });
});

test('a stunt pressed again queues another repetition, at most three ahead', () => {
  const duration = gestureDuration.flip;
  let flip = nextMotion(null, 'flip', T);
  expect(motionEnd(flip)).toBe(T + duration);
  flip = nextMotion(flip, 'flip', T + 300);
  expect(motionEnd(flip)).toBe(T + 2 * duration);
  for (let i = 0; i < 10; i++) flip = nextMotion(flip, 'flip', T + 320 + i * 10);
  expect(motionEnd(flip)).toBe(T + 4 * duration);
  // The repetition under way is not disturbed.
  expect(sampleMotion(flip, T + 500).layers).toEqual([
    { kind: 'flip', weight: 1, ms: 500, enter: 1, exit: 0, rep: 0, reps: 4, still: false },
  ]);
  expect(sampleMotion(flip, T + 2.5 * duration).layers[0]).toMatchObject({ rep: 2, reps: 4 });
});

test('a gesture pressed during a stunt waits for the landing', () => {
  const duration = gestureDuration.flip;
  const flips = nextMotion(nextMotion(null, 'flip', T), 'flip', T + 100);
  const wave = nextMotion(flips, 'wave', T + 400);
  // The flip under way finishes; the queued one is dropped.
  expect(wave).toMatchObject({ kind: 'wave', at: T + duration, from: { kind: 'flip', reps: 1 } });
  expect(showing(wave, T + 500)?.kind).toBe('flip');
  expect(kinds(wave, T + 500)).toEqual(['flip']);
  expect(kinds(wave, T + duration + 100)).toEqual(['wave']);
  expect(motionEnd(wave)).toBe(T + duration + gestureDuration.wave);
  // Pressing the waiting gesture again changes nothing; pressing the stunt returns to it.
  expect(nextMotion(wave, 'wave', T + 600)).toEqual(wave);
  const back = nextMotion(wave, 'flip', T + 600);
  expect(back).toEqual({ kind: 'flip', at: T + 600, reps: 2, since: T });
});

test('a spin keeps its boost, and a stunt after it waits for the turn to stop', () => {
  const spin = nextMotion(null, 'spin', T);
  const boosted = nextMotion(spin, 'spin', T + 200);
  expect(boosted).toEqual({ ...nextSpin(spin, T + 200), since: T });
  const jump = nextMotion(boosted, 'jump', T + 300);
  expect(jump.at).toBe(motionEnd(boosted));
  expect(sampleMotion(jump, T + 350)).toEqual(sampleMotion(boosted, T + 350));
  expect(kinds(jump, jump.at + 100)).toEqual(['jump']);
});

/** How far the legs of a split are apart, from 0 standing to 1 on the floor. */
const open = (g: OrbitGesture, now: number): number => {
  const layer = sampleMotion(g, now).layers.find(({ kind }) => kind === 'split');
  return layer ? layer.enter * (1 - layer.exit) : 0;
};

test('a split pressed again stays down longer', () => {
  const duration = gestureDuration.split;
  const down = nextMotion(null, 'split', T);
  const held = nextMotion(down, 'split', T + 1500);
  expect(held).toEqual({ kind: 'split', at: T + 1500, since: T });
  expect(motionEnd(held)).toBe(T + 1500 + duration);
  // The split shapes its own way down, so its pose is never thinned out by a weight.
  expect(sampleMotion(down, T + 200).layers[0]).toMatchObject({ kind: 'split', weight: 1 });
  expect(open(down, T + 200)).toBeGreaterThan(0);
  expect(open(down, T + 200)).toBeLessThan(0.3);
  expect(open(held, T + duration)).toBe(1);
});

test('another gesture lets a split slide back up first, from wherever it is', () => {
  const down = nextMotion(null, 'split', T);
  const wave = nextMotion(down, 'wave', T + 2000);
  expect(wave.at).toBe(T + 2000 + splitFades.exit);
  expect(open(wave, T + 2000)).toBe(1);
  expect(open(wave, T + 2000 + splitFades.exit / 2)).toBeCloseTo(0.5, 6);
  expect(kinds(wave, wave.at - 1)).toEqual(['split']);
  expect(kinds(wave, wave.at + 1)).toEqual(['wave']);
  // Pressed while the legs are still sliding apart, it turns them round without a jump.
  const early = nextMotion(down, 'wave', T + 300);
  expect(early.at).toBe(T + 300 + splitFades.exit);
  expect(open(early, T + 300)).toBeCloseTo(open(down, T + 300), 9);
  expect(open(early, early.at - 1)).toBeLessThan(0.001);
});

test('a split pressed while it rises slides back down from where it is', () => {
  const duration = gestureDuration.split;
  const down = nextMotion(null, 'split', T);
  const at = T + duration - 300;
  const halfway = open(down, at);
  expect(halfway).toBeGreaterThan(0.1);
  expect(halfway).toBeLessThan(0.9);
  const again = nextMotion(down, 'split', at);
  expect(again).toEqual({ kind: 'split', at, since: T, resumed: { at, level: halfway } });
  expect(open(again, at)).toBeCloseTo(halfway, 9);
  expect(open(again, at + splitFades.enter)).toBe(1);
});

test('reduced motion holds one still pose and no turn', () => {
  const flip = nextMotion(null, 'flip', T);
  const still = { layers: [], yaw: 0, windup: 0, drive: 0 };
  const shown = sampleMotion(flip, T + 500, true);
  expect(shown).toMatchObject({ yaw: 0, windup: 0, drive: 0 });
  expect(shown.layers).toHaveLength(1);
  expect(shown.layers[0]).toMatchObject({ kind: 'flip', weight: 1, still: true });
  expect(sampleMotion({ kind: 'spin', at: T }, T + 300, true)).toEqual({ ...still, drive: 0.6 });
  expect(sampleMotion(flip, T + gestureDuration.flip, true)).toEqual(still);
});

test('turning the figure by hand stops its spinning and nothing else', () => {
  expect(withoutTurning({ kind: 'spin', at: T })).toBeNull();
  const waiting = nextMotion({ kind: 'spin', at: T }, 'wave', T + 100);
  expect(withoutTurning(waiting)).toEqual({ kind: 'wave', at: waiting.at });
  const kick = nextMotion(null, 'kick', T);
  expect(withoutTurning(kick)).toEqual(kick);
  const crossfade = nextMotion({ kind: 'wave', at: T }, 'cheer', T + 100);
  expect(withoutTurning(crossfade)).toEqual(crossfade);
});

test('a hand turn drops a waiting spin and leaves what it waits for to finish', () => {
  for (const kind of ['flip', 'split'] as const) {
    const waiting = nextMotion(nextMotion(null, kind, T), 'spin', T + 300);
    expect(waiting.kind).toBe('spin');
    const left = withoutTurning(waiting);
    expect(left?.kind).toBe(kind);
    expect(left).toEqual(waiting.from ?? null);
    // The figure is back on its feet at the moment the spin would have begun.
    expect(left && motionEnd(left)).toBe(waiting.at);
  }
  // A spin over a fading emote waits for nothing.
  expect(withoutTurning(nextMotion({ kind: 'wave', at: T }, 'spin', T + 100))).toBeNull();
});

test('an exercise pressed again queues another repetition', () => {
  for (const kind of ['squat', 'jacks'] as const) {
    const duration = gestureDuration[kind];
    const once = nextMotion(null, kind, T);
    const twice = nextMotion(once, kind, T + 400);
    expect(motionEnd(twice)).toBe(T + 2 * duration);
    expect(sampleMotion(twice, T + duration + 100).layers[0]).toMatchObject({
      kind,
      rep: 1,
      reps: 2,
    });
    // Another gesture waits until the repetition under way is done.
    expect(nextMotion(twice, 'wave', T + 500).at).toBe(T + duration);
  }
});

test('boxing and the squat dance shape their own start and finish', () => {
  for (const kind of ['box', 'prisyadka'] as const) {
    const begun = nextMotion(null, kind, T);
    // The pose is never thinned out by a weight, even while it comes in.
    expect(sampleMotion(begun, T + 100).layers[0]).toMatchObject({ kind, weight: 1, exit: 0 });
    expect(sampleMotion(begun, T + 100).layers[0]?.enter).toBeLessThan(0.3);
    const held = nextMotion(begun, kind, T + 2000);
    expect(motionEnd(held)).toBe(T + 2000 + gestureDuration[kind]);
    expect(sampleMotion(held, T + gestureDuration[kind]).layers[0]).toMatchObject({ exit: 0 });
  }
});

test('another gesture waits for a boxer or a dancer to stand up straight', () => {
  for (const kind of ['box', 'prisyadka'] as const) {
    const wave = nextMotion(nextMotion(null, kind, T), 'wave', T + 1500);
    // The way back starts at once and takes well under a second.
    expect(wave.at).toBeGreaterThan(T + 1800);
    expect(wave.at).toBeLessThan(T + 2300);
    expect(sampleMotion(wave, T + 1500).layers[0]).toMatchObject({ kind, weight: 1, exit: 0 });
    expect(sampleMotion(wave, wave.at - 1).layers[0]?.exit).toBeGreaterThan(0.99);
    expect(kinds(wave, wave.at - 1)).toEqual([kind]);
    expect(kinds(wave, wave.at + 1)).toEqual(['wave']);
  }
});
