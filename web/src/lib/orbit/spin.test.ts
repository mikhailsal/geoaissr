import { expect, test } from 'bun:test';
import { composePose } from './choreography';
import { nextSpin, spinDuration, spinMotion } from './spin';
import { gestureDuration, type OrbitGesture } from './types';

const start = 10_000;
const single: OrbitGesture = { kind: 'spin', at: start };

test('a single turn winds up before full speed and lands facing forward', () => {
  const before = spinMotion(single, start + 0.12 * gestureDuration.spin);
  const middle = spinMotion(single, start + 0.5 * gestureDuration.spin);
  expect(before.windup).toBeGreaterThan(0.7);
  expect(before.angle).toBeLessThan(0.15);
  expect(middle.windup).toBe(0);
  expect(middle.drive).toBe(1);
  expect(middle.angle).toBeCloseTo(Math.PI);
  expect(spinMotion(single, start + gestureDuration.spin)).toEqual({
    angle: 2 * Math.PI,
    speed: 0,
    drive: 0,
    windup: 0,
  });
});

test('rapid clicks boost from the current angle and brake promptly after the last click', () => {
  let motion = single;
  for (let i = 1; i <= 20; i++) {
    const at = start + i * 45;
    const before = spinMotion(motion, at);
    motion = nextSpin(motion, at);
    const boosted = spinMotion(motion, at);
    expect(boosted.angle).toBeCloseTo(before.angle, 9);
    expect(boosted.speed).toBeGreaterThanOrEqual(Math.min(before.speed, 0.042));
    if (i === 1) expect(boosted.speed).toBeGreaterThan(before.speed);
  }
  const stop = motion.at + spinDuration(motion);
  expect(stop - motion.at).toBeLessThanOrEqual(400);
  const rest = spinMotion(motion, stop);
  expect(rest.speed).toBe(0);
  expect(rest.angle / (2 * Math.PI)).toBeCloseTo(Math.round(rest.angle / (2 * Math.PI)), 9);
  expect(spinMotion(motion, stop + 2000)).toEqual(rest);
  expect(nextSpin(motion, stop)).toEqual({ kind: 'spin', at: stop });
});

test('the windup and pivot articulate the skeleton before the whole avatar turns', () => {
  const channels = (windup: number, drive: number): number[] => {
    const pose = composePose(0, { layers: [], yaw: 0, windup, drive }, { scaleY: 1, sway: 0.25 });
    return [pose.body, ...pose.arms, ...pose.legs].flatMap((part) => Object.values(part));
  };
  const changed = (a: number[], b: number[]): number =>
    a.filter((value, i) => value !== b[i]).length;
  const rest = channels(0, 0);
  const prepared = channels(1, 0);
  const turning = channels(0, 1);
  expect(changed(prepared, rest)).toBeGreaterThan(8);
  expect(changed(turning, prepared)).toBeGreaterThan(8);
});
