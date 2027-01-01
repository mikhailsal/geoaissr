import type { BotTokenUsage } from '../../../shared/bot-results.ts';
import type { RoundTarget } from '../../engine/types.ts';
import { isoCodesOfCountryIds } from '../../maps/countries.ts';
import { cleanupBotHandle } from '../process.ts';
import type { Question } from './broker.ts';
import { reportRoleUsage, runIds, type DetectiveRun } from './run.ts';
import { roundOver, turnsLeft, type ToolReply } from './state.ts';

/**
 * `--fake` mode: a scripted brain and scripted eyes play one Detective round without a CLI. They
 * call the real session, so the report, the exchanges, a drive, an unreadable text and the control
 * check all pass through the same handlers and reach the journal the same way as in a live round.
 */

const pause = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms));

function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

function near(target: RoundTarget, delta: number): { lat: number; lng: number } {
  return { lat: clampLat(target.lat + delta), lng: target.lng + delta };
}

/** Token counts that are plainly made up: fake mode has no CLI to report real ones. */
function fakeUsage(inputTokens: number, outputTokens: number): BotTokenUsage {
  return {
    inputTokens,
    outputTokens,
    cachedInputTokens: 0,
    totalTokens: inputTokens + outputTokens,
  };
}

const FAKE_REPORT = {
  sections: {
    texts: [
      { text: '«MAGAZIN 24» — sign above the entrance to a single-storey building', frame: 2 },
    ],
    road: [
      { text: 'Driving side: right — cars parked along the right edge', frame: 1 },
      { text: 'Road runs: north and south; houses visible to the north', frame: 1 },
      { text: 'Asphalt, dashed white centre line', frame: 3 },
    ],
    vehicles: [{ text: 'Light-coloured sedan, blurred plate', frame: 2 }],
    poles_signs: [{ text: 'Concrete poles with three wires along the road', frame: 4 }],
    buildings: [{ text: 'Single-storey houses with pitched roofs', frame: 2 }],
    nature: [
      { text: 'Sun: high in the south', frame: 3 },
      { text: 'Deciduous trees, grass along the shoulders', frame: 4 },
    ],
    unusual: [],
  },
};

type Call = (tool: string, args?: unknown) => Promise<ToolReply>;

async function fakeAnswer(
  run: DetectiveRun,
  call: Call,
  q: Question,
  n: number,
): Promise<Record<string, unknown>> {
  const frames = run.session.state.frames;
  const lastFrame = (): number => frames[frames.length - 1]?.n ?? 1;
  if (q.kind === 'drive') {
    const moved = await call('move', { heading: q.heading, distance_m: q.distance_m });
    if (moved.isError) return { n, value: 'no_road' };
    return {
      n,
      value: 'Junction with a blue sign, then a row of single-storey houses.',
      confidence: 'sure',
      frame: lastFrame(),
    };
  }
  // One text stays unreadable and one answer is unsure, so the card shows both marks.
  if (q.kind === 'text') {
    return q.target.includes('sign')
      ? {
          n,
          value: 'MAGAZIN 24 | +00 555 0100',
          confidence: 'sure',
          frame: run.params.target.nmpzFrame ? 1 : 2,
        }
      : { n, value: 'unreadable' };
  }
  if (q.topic.includes('soil')) {
    return { n, value: 'The shoulder is light gravel.', confidence: 'unsure', frame: lastFrame() };
  }
  return {
    n,
    value: 'Dashed white centre line, solid edge lines.',
    confidence: 'sure',
    frame: lastFrame(),
  };
}

async function runFakeEyes(run: DetectiveRun, stepDelayMs: number): Promise<void> {
  const s = run.session.state;
  const call: Call = (tool, args = {}) => run.session.call('eyes', tool, args);
  await call('observe');
  await pause(stepDelayMs);
  if (turnsLeft(s) > 0) await call('look', { heading: 90, pitch: 0, fov: 30 });
  await pause(stepDelayMs);
  const sections = run.params.target.nmpzFrame
    ? Object.fromEntries(
        Object.entries(FAKE_REPORT.sections).map(([section, lines]) => [
          section,
          lines.map((line) => ({ ...line, frame: 1 })),
        ]),
      )
    : FAKE_REPORT.sections;
  if ((await call('report', { sections })).isError) return;
  while (!roundOver(s)) {
    if ((await call('next_request')).isError) return;
    const request = s.broker.current();
    if (!request) continue;
    await pause(stepDelayMs);
    const answers: Array<Record<string, unknown>> = [];
    for (const [idx, q] of request.questions.entries()) {
      answers.push(await fakeAnswer(run, call, q, idx + 1));
    }
    await call('answer', { request_id: request.id, answers });
  }
}

/** The three asks of the fake brain: a first look, a drive (or a second look) and the control. */
function fakeAsks(run: DetectiveRun): Array<Record<string, unknown>> {
  const { target } = run.params;
  const second: Question = run.canMove
    ? { kind: 'drive', heading: 0, distance_m: 400, topic: 'direction signs and nameplates' }
    : { kind: 'describe', topic: 'poles and wires: pole shape and wire count' };
  return [
    {
      hypothesis:
        'Right-hand traffic and Latin script fit several places. Road markings and sign text should narrow it down.',
      finding:
        'The report shows right-hand traffic, Latin script on a sign and the sun to the south.',
      current_guess: near(target, 1.5),
      requests: [
        { kind: 'describe', topic: 'road markings: centre and edge line colours' },
        { kind: 'text', target: `sign above the entrance, frame ${target.nmpzFrame ? 1 : 2}` },
      ],
    },
    {
      hypothesis: 'The markings fit both theories. I need a place name on a sign.',
      finding:
        'The dashed white centre line and solid edge lines make the neighbouring region less likely.',
      shifts: [
        { version: 'Neighbouring region', effect: 'weaker', because: 'Different road markings.' },
      ],
      current_guess: near(target, 0.8),
      requests: [second, { kind: 'text', target: 'plate of the nearest car' }],
    },
    {
      hypothesis:
        'My theory depends on the colour of the shoulders. I will check it again before guessing.',
      finding: target.nmpzFrame
        ? 'The single frame shows wires and poles. The plate is unreadable.'
        : 'The new position showed a blue sign and similar houses. The plate is unreadable.',
      current_guess: near(target, 0.5),
      control: true,
      requests: [{ kind: 'describe', topic: 'soil and shoulders: colour' }],
    },
  ];
}

/** Resolves to true when the final guess was accepted. Exported for its test. */
export async function runFakeBrain(run: DetectiveRun, stepDelayMs: number): Promise<boolean> {
  const s = run.session.state;
  const { target, slot } = run.params;
  const call: Call = (tool, args = {}) => run.session.call('brain', tool, args);
  // An error reply means there will be no report (the eyes are gone or time is short). It comes
  // back without a wait, so asking again in a loop would never let the server do anything else.
  let reportLost = false;
  while (!s.briefed && !roundOver(s) && !reportLost) {
    reportLost = (await call('briefing')).isError === true;
  }
  for (const ask of reportLost ? [] : fakeAsks(run)) {
    await pause(stepDelayMs);
    if (roundOver(s)) return false;
    await call('ask', ask);
  }
  await pause(stepDelayMs);
  const [iso = target.countryId] = isoCodesOfCountryIds([target.countryId]);
  const country =
    iso && /^[A-Z]{2}$/u.test(iso)
      ? (new Intl.DisplayNames('en', { type: 'region' }).of(iso) ?? iso)
      : 'this region';
  const summary = `I saw no frames. From my partner’s report and answers I settled on ${country} and rechecked the decisive clue.`;
  await call('final_guess', {
    ...near(target, 0.4),
    confidence: 'country',
    clue: 'Road markings and poles match the local style, and the sign uses Latin script.',
    finding: 'The control check confirmed the colour of the shoulders.',
    summary,
    quip:
      slot.personalityPreset === 'braggart'
        ? 'I got it without even looking!'
        : 'Thanks to my eyes.',
  });
  return s.final;
}

export function startFakeDetective(run: DetectiveRun): void {
  const { ctx, handle } = run;
  const stepDelayMs = ctx.fakeStepDelayMs ?? 250;
  const ids = runIds(run);
  ctx.logger?.log('harness_start', { slotId: ids.botId, mode: 'fake', playStyle: 'detective' });
  const eyes = runFakeEyes(run, stepDelayMs).catch(() => {
    // The fake brain reports the round; a broken fake eyes only shows up as unanswered asks.
    run.session.eyesExited();
  });
  void runFakeBrain(run, stepDelayMs)
    .then(async (final) => {
      run.session.end();
      await eyes;
      if (handle.stopped) return;
      reportRoleUsage(run, 'eyes', fakeUsage(4200, 380));
      reportRoleUsage(run, 'brain', fakeUsage(2600, 540));
      ctx.dispatch({
        type: 'bot_finished',
        ...ids,
        aborted: !final,
        reason: final ? 'finished turn' : 'exited without an answer',
      });
    })
    .catch((err: unknown) => {
      if (handle.stopped) return;
      const tail = (err instanceof Error ? err.message : String(err)).slice(-300);
      ctx.dispatch({
        type: 'bot_finished',
        ...ids,
        aborted: true,
        reason: 'simulation failed',
        diagnosticsTail: tail,
      });
    })
    .finally(() => {
      ctx.logger?.log('harness_end', { slotId: ids.botId, mode: 'fake', aborted: handle.stopped });
      cleanupBotHandle(ctx.api, ctx.activeHandles, handle);
    });
}
