import { expect, test } from 'bun:test';
import { ASK, FINAL, REPORT, answerCurrent, briefed, makeSession } from './test-helpers.ts';

test('briefing waits for the report and returns it with place words masked', async () => {
  const { session, log } = makeSession({ briefingWaitMs: 2000 });
  // After the first frames the eyes are sent to the text hunt, not to next_request.
  const seen = await session.call('eyes', 'observe', {});
  expect(seen.text).toContain('hunt for text');
  expect(seen.images).toHaveLength(4);
  const waiting = session.call('brain', 'briefing', {});
  const filed = await session.call('eyes', 'report', REPORT);
  expect(filed.isError).toBeUndefined();
  const reply = await waiting;
  expect(reply.isError).toBeUndefined();
  expect(reply.text).toContain('«LAWSON» — sign on a […] shop (frame 1)');
  expect(reply.text).toContain('Road:\n- Driving side: left');
  expect(reply.text).toContain('Nature:\n- nothing noted');
  expect(reply.text).toContain('Partner’s paid turns left: 4.');
  // The brain never receives an image.
  expect(reply.images).toBeUndefined();
  // The journal gets the four start frames and the report as the brain read it.
  expect(log.frames.map((f) => [f.turn, f.n, f.action])).toEqual([
    [0, 1, 'observe'],
    [0, 2, 'observe'],
    [0, 3, 'observe'],
    [0, 4, 'observe'],
  ]);
  expect(log.steps).toEqual([
    {
      turn: 0,
      patch: {
        report: [
          { section: 'texts', text: '«LAWSON» — sign on a […] shop', frame: 1 },
          { section: 'road', text: 'Driving side: left — cars parked on the left', frame: 2 },
        ],
      },
    },
  ]);
});

test('a briefing with no report yet asks the brain to call again', async () => {
  const { session } = makeSession({ briefingWaitMs: 30 });
  const reply = await session.call('brain', 'briefing', {});
  expect(reply.isError).toBeUndefined();
  expect(reply.text).toContain('Report not ready yet');
  expect(session.state.briefed).toBe(false);
});

test('a briefing after the eyes left tells the brain to guess at once', async () => {
  const { session } = makeSession({ briefingWaitMs: 2000 });
  const waiting = session.call('brain', 'briefing', {});
  session.eyesExited();
  const reply = await waiting;
  expect(reply.isError).toBe(true);
  expect(reply.text).toContain('final_guess');
});

test('the eyes must file the report before the first request, and only once', async () => {
  const { session } = makeSession();
  const early = await session.call('eyes', 'report', REPORT);
  expect(early.text).toContain('Call observe first');
  await session.call('eyes', 'observe', {});
  const noReport = await session.call('eyes', 'next_request', {});
  expect(noReport.isError).toBe(true);
  expect(noReport.text).toContain('call report');
  const empty = await session.call('eyes', 'report', { sections: {} });
  expect(empty.text).toContain('Empty report');
  const unknown = await session.call('eyes', 'report', { sections: { guess: [] } });
  expect(unknown.isError).toBe(true);
  await session.call('eyes', 'report', {
    sections: { road: [{ text: 'dirt road', frame: 9 }] },
  });
  const again = await session.call('eyes', 'report', REPORT);
  expect(again.text).toContain('Report already accepted');
  expect(session.state.report).toEqual([{ section: 'road', text: 'dirt road', frame: 9 }]);
});

test('each role reaches only its own tools', async () => {
  const { session } = makeSession();
  expect((await session.call('brain', 'observe', {})).text).toContain('unavailable to the brain');
  expect((await session.call('brain', 'look', { heading: 0 })).isError).toBe(true);
  expect((await session.call('eyes', 'ask', ASK)).text).toContain('unavailable to the eyes');
  expect((await session.call('eyes', 'final_guess', FINAL)).isError).toBe(true);
  expect(session.state.frames).toHaveLength(0);
  expect(session.submittedGuess()).toBe(false);
});

test('an ask needs the briefing first, then finding and current_guess', async () => {
  const { session, log } = makeSession();
  await session.call('eyes', 'observe', {});
  await session.call('eyes', 'report', REPORT);
  const early = await session.call('brain', 'ask', ASK);
  expect(early.text).toContain('Call briefing first');
  await session.call('brain', 'briefing', {});
  const bare = { hypothesis: ASK.hypothesis, requests: ASK.requests };
  const refused = await session.call('brain', 'ask', bare);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain('GEO_BOT_JOURNAL_FIELD_MISSING');
  expect(refused.text).toContain('from the report');
  expect(session.state.asks).toBe(0);
  // Logged with the same fields as the camera bot's journal correction.
  expect(log.corrections).toEqual([
    {
      role: 'brain',
      tool: 'ask',
      reason: 'finding,current_guess',
      missing: ['finding', 'current_guess'],
      code: 'GEO_BOT_JOURNAL_FIELD_MISSING',
    },
  ]);
  // One correction per step: the same call again is accepted and the step is marked as missing.
  const asked = session.call('brain', 'ask', bare);
  await answerCurrent(session, [
    { n: 1, value: 'not_visible' },
    { n: 2, value: 'not_visible' },
  ]);
  expect((await asked).isError).toBeUndefined();
  expect(log.findings).toEqual([{ turn: 0, findingState: 'missing', pointMissing: true }]);
});

test('a request that asks a question or names a place is refused and not counted', async () => {
  const { session, log } = await briefed();
  const withMark = await session.call('brain', 'ask', {
    ...ASK,
    requests: [{ kind: 'describe', topic: 'plate colour?' }],
  });
  expect(withMark.text).toContain('GEO_DETECTIVE_QUESTION_FORM');
  const withAuxiliary = await session.call('brain', 'ask', {
    ...ASK,
    requests: [{ kind: 'describe', topic: 'are there palms along the road' }],
  });
  expect(withAuxiliary.text).toContain('GEO_DETECTIVE_QUESTION_FORM');
  const place = await session.call('brain', 'ask', {
    ...ASK,
    requests: [{ kind: 'text', target: 'Japanese sign' }],
  });
  expect(place.text).toContain('GEO_DETECTIVE_PLACE_WORD');
  expect(session.state.asks).toBe(0);
  expect(session.state.broker.hasPending()).toBe(false);
  expect(log.steps.filter((s) => s.turn > 0)).toEqual([]);
});

test('the eyes answer in their own words with a confidence; the brain reads it masked', async () => {
  const { session, log } = await briefed();
  const asked = session.call('brain', 'ask', { ...ASK, control: true });
  const noConfidence = await answerCurrent(session, [
    { n: 1, value: 'narrow yellow plates', frame: 2 },
    { n: 2, value: 'not_visible' },
  ]);
  expect(noConfidence.isError).toBe(true);
  expect(noConfidence.text).toContain('provide confidence');
  const badFrame = await answerCurrent(session, [
    { n: 1, value: 'narrow yellow plates', confidence: 'sure', frame: 9 },
    { n: 2, value: 'no_road' },
  ]);
  expect(badFrame.text).toContain('frame 9 does not exist');
  expect(badFrame.text).toContain('no_road is only for a drive');
  const ack = await answerCurrent(session, [
    { n: 1, value: 'narrow yellow plates, like on Thai taxis', confidence: 'unsure', frame: 2 },
    { n: 2, value: 'unreadable' },
  ]);
  expect(ack.isError).toBeUndefined();
  const reply = await asked;
  expect(reply.text).toContain('narrow yellow plates, like on […] taxis (unsure, frame 2)');
  expect(reply.text).toContain('unreadable');
  // The journal step of the first exchange: opened as pending, then settled with masked text.
  const patches = log.steps.filter((s) => s.turn === 1).map((s) => s.patch);
  expect(patches[0]?.reason).toBe(ASK.hypothesis);
  expect(patches[0]?.control).toBe(true);
  expect(patches[0]?.requests?.map((r) => r.status)).toEqual(['pending', 'pending']);
  expect(patches[1]?.requests).toEqual([
    {
      n: 1,
      kind: 'describe',
      text: 'licence plates: shape and colours',
      status: 'answered',
      value: 'narrow yellow plates, like on […] taxis',
      confidence: 'unsure',
      frame: 2,
    },
    {
      n: 2,
      kind: 'text',
      text: 'blue plaque on the house, frame 2',
      status: 'abstained',
      value: 'unreadable',
    },
  ]);
  // The finding of the first ask describes the report step, and its point is a checkpoint.
  expect(log.findings[0]).toEqual({
    turn: 0,
    findingState: 'recorded',
    finding: ASK.finding,
    currentGuess: { lat: 35, lng: 139 },
  });
  expect(log.guesses).toEqual([
    { guess: { lat: 35, lng: 139, explanation: '' }, finalized: false },
  ]);
});
