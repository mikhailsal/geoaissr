// Value: protects=the texts the brain and eyes read: every answer status, frame notes, urgency, journal requests; fails_when=a status line, the 15 s final nudge or the drive/text wording changes; why_new=session tests cover only a few statuses; seam=none; no_claim=how a model reacts to the text
import { expect, test } from 'bun:test';
import type { AskOutcome, Question, SettledItem } from './broker.ts';
import {
  brainStatusLines,
  formatAskOutcome,
  formatRequestForEyes,
  journalRequests,
} from './format.ts';
import { makeSession } from './test-helpers.ts';

function stateWith(leftMs: number, moveEnabled = true) {
  const {
    session: { state: s },
  } = makeSession({ getRemainingMs: () => leftMs, moveLimit: 4, moveEnabled });
  s.turnsUsed = 1;
  s.frames.push(
    { n: 1, action: 'observe', heading: 0, fromStartM: 0, fromStartDir: null },
    { n: 5, action: 'move', heading: 45, fromStartM: 640.4, fromStartDir: 'NE' },
  );
  return s;
}

const DESCRIBE: Question = { kind: 'describe', topic: 'licence plates' };
const TEXT: Question = { kind: 'text', target: 'large sign' };
const DRIVE: Question = {
  kind: 'drive',
  heading: 44.6,
  distance_m: 200.4,
  topic: 'direction signs',
};

function item(n: number, question: Question, rest: Partial<SettledItem>): SettledItem {
  return { n, question, status: 'answered', value: null, frame: null, ...rest };
}

test('every answer status reads differently and frames far from the start are located', () => {
  const s = stateWith(60_000);
  const items = [
    item(1, DESCRIBE, { value: 'yellow', confidence: 'unsure', frame: 5 }),
    item(2, TEXT, { value: 'LAWSON', frame: 1 }),
    item(3, DRIVE, { status: 'abstained', value: 'no_road' }),
    item(4, DESCRIBE, { status: 'abstained', value: 'hard to see' }),
    item(5, TEXT, { status: 'timeout' }),
    item(6, DESCRIBE, { status: 'eyes_down' }),
  ];
  const outcome: AskOutcome = { requestId: 'r7', items, cycleMs: 5, settledBy: 'answer' };
  expect(formatAskOutcome(s, outcome).split('\n')).toEqual([
    'Answers to request r7:',
    '1. «licence plates»: yellow (unsure, frame 5, 640 m NE from the start)',
    '2. Text «large sign»: "LAWSON" (frame 1)',
    '3. Drive 200 m at 45°, «direction signs»: could not drive',
    '4. «licence plates»: hard to see',
    '5. Text «large sign»: your partner did not answer in time',
    '6. «licence plates»: no answer, your partner’s process exited',
    'Time left: 60 s. Partner’s paid turns left: 3.',
  ]);
});

test('with 15 s or less left the brain is told to give the final guess at once', () => {
  expect(brainStatusLines(stateWith(16_000))).toHaveLength(1);
  const last = brainStatusLines(stateWith(15_000));
  expect(last).toHaveLength(2);
  expect(last[1]).toContain('final_guess');
  expect(brainStatusLines(stateWith(-5))[0]).toContain('Time left: 0 s.');
});

test('the request for the eyes names each kind, the frames, and the time it has left', () => {
  const plain = formatRequestForEyes(stateWith(60_000), {
    id: 'r1',
    questions: [DESCRIBE, TEXT],
    leftMs: 30_000,
  });
  expect(plain).toContain('1. Describe in your own words');
  expect(plain).toContain('2. Copy this text verbatim: «large sign»');
  expect(plain).toContain('Available frames: 1 (observe 0°), 5 (move 45°).');
  expect(plain).toContain('(look and move): 3');
  expect(plain).toContain('up to 30 s for this request');
  const drive = formatRequestForEyes(stateWith(60_000, false), {
    id: 'r2',
    questions: [DRIVE],
    // Near the end of a round the brain waits less than the usual limit, and the eyes are told so.
    leftMs: 12_400,
  });
  expect(drive).toContain('move(heading=45, distance_m=200)');
  expect(drive).toContain('up to 12 s for this request');
  expect(drive).toContain('(look): 3');
  expect(
    formatRequestForEyes(makeSession({ getRemainingMs: () => 1, moveLimit: 1 }).session.state, {
      id: 'r3',
      questions: [DESCRIBE],
      leftMs: 400,
    }),
  ).toContain('No frames yet');
});

test('journal requests are pending until settled and carry the drive geometry', () => {
  expect(journalRequests([DRIVE, TEXT], null)).toEqual([
    {
      n: 1,
      kind: 'drive',
      text: 'direction signs',
      heading: 44.6,
      distanceM: 200.4,
      status: 'pending',
    },
    { n: 2, kind: 'text', text: 'large sign', status: 'pending' },
  ]);
  const settled = journalRequests(
    [TEXT],
    [item(1, TEXT, { value: 'LAWSON', confidence: 'sure', frame: 2 })],
  );
  expect(settled).toEqual([
    {
      n: 1,
      kind: 'text',
      text: 'large sign',
      status: 'answered',
      value: 'LAWSON',
      confidence: 'sure',
      frame: 2,
    },
  ]);
});
