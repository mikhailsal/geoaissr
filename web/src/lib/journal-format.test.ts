import { expect, test } from 'bun:test';
import type { JournalStep } from '$shared/bot-journal';
import {
  awayFromStart,
  disclosureLabel,
  findingLine,
  formatKm,
  frameName,
  pinLine,
  shiftLabel,
  stepTitle,
} from './journal-format';

function step(partial: Partial<JournalStep>): JournalStep {
  return { index: 1, kind: 'look', frames: [], findingState: 'recorded', atMs: 0, ...partial };
}

const frame = (params: NonNullable<JournalStep['frames'][number]['params']>) => ({
  label: 'x',
  thumbUrl: '/t',
  params,
});

test('step titles come from action and camera params', () => {
  expect(stepTitle(step({ kind: 'observe', index: 0 }))).toBe('First look');
  expect(stepTitle(step({ frames: [frame({ heading: 90, fov: 45 })] }))).toBe(
    'Zoom 2.0× · heading 90°',
  );
  expect(stepTitle(step({ frames: [frame({ heading: 10, fov: 90 })] }))).toBe('Look · heading 10°');
  expect(stepTitle(step({ kind: 'move', frames: [frame({ heading: 0, step: 2 })] }))).toBe(
    'Step 2 · heading 0°',
  );
  expect(stepTitle(step({ kind: 'move' }))).toBe('Move');
  // A long move shows the road distance it covered.
  expect(
    stepTitle(step({ kind: 'move', frames: [frame({ heading: 40, step: 2, distanceM: 432 })] })),
  ).toBe('Step 2 · heading 40° · 432 m');
  expect(stepTitle(step({}))).toBe('Look');
});

test('frame names follow «Frame for step N: action»', () => {
  expect(frameName(step({ kind: 'move', index: 2 }), 'x')).toBe('Frame for step 2: Move');
  expect(frameName(step({ kind: 'observe', index: 0 }), 'Север')).toBe(
    'Frame for step 0: First look — Север',
  );
});

test('disclosure label pluralizes steps', () => {
  expect(disclosureLabel(1)).toBe('Step by step (1 step)');
  expect(disclosureLabel(2)).toBe('Step by step (2 steps)');
  expect(disclosureLabel(5)).toBe('Step by step (5 steps)');
  expect(disclosureLabel(11)).toBe('Step by step (11 steps)');
  expect(disclosureLabel(21)).toBe('Step by step (21 steps)');
});

test('shift labels are text', () => {
  expect(shiftLabel('excluded')).toBe('Ruled out');
  expect(shiftLabel('weaker')).toBe('Less likely');
  expect(shiftLabel('stronger')).toBe('More likely');
});

test('pin lines cover first, moved, zero and missing points', () => {
  expect(pinLine(step({ currentGuess: { lat: 1, lng: 2 } }))).toBe('first pin');
  expect(pinLine(step({ movedKm: 0 }))).toBe('pin did not move');
  expect(pinLine(step({ movedKm: 0.04 }))).toBe('pin moved less than 0.1 km');
  expect(pinLine(step({ movedKm: 2.54 }))).toBe('pin moved 2.5 km');
  expect(pinLine(step({ movedKm: 1234.4 }))).toContain('1');
  expect(pinLine(step({ pointMissing: true }))).toBe('new pin not recorded');
  expect(pinLine(step({}))).toBeNull();
  expect(formatKm(12.6)).toBe('13');
});

test('finding lines handle every state', () => {
  expect(findingLine(step({ finding: 'Видна разметка' }))?.placeholder).toBe(false);
  expect(findingLine(step({ findingState: 'missing' }))?.text).toBe('no finding recorded');
  expect(findingLine(step({ findingState: 'round-ended' }))?.text).toBe(
    'round ended before the finding',
  );
  expect(findingLine(step({ findingState: 'pending' }))?.text).toBe(
    'round ended before the finding',
  );
  expect(findingLine(step({ findingState: 'recorded' }))).toBeNull();
});

test('a Detective exchange is titled by its number, and its frames by their own number', () => {
  expect(stepTitle(step({ kind: 'ask', index: 2 }))).toBe('Request 2');
  expect(stepTitle(step({ kind: 'ask', index: 3, control: true }))).toBe(
    'Request 3 · control check',
  );
  expect(frameName(step({ kind: 'ask', index: 2 }), 'шаг 1', 6)).toBe('Frame 6: шаг 1');
  expect(frameName(step({ kind: 'observe', index: 0 }), ' ', 3)).toBe('Frame 3');
  // A frame taken after a drive says how far from the start it is.
  expect(frameName(step({ kind: 'ask', index: 2 }), 'шаг 1', 6, 412.4)).toBe(
    'Frame 6: шаг 1 · 412 m from start',
  );
  expect(frameName(step({ kind: 'ask', index: 2 }), '', 6, 412.4)).toBe(
    'Frame 6: 412 m from start',
  );
  expect(awayFromStart(0)).toBeNull();
  expect(awayFromStart(undefined)).toBeNull();
});
