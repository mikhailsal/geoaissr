import type { Shift } from '../../shared/bot-journal.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import type { BotGuessData, EngineEvent, RoundTarget } from '../engine/types.ts';
import type { BotImageService } from '../images/bot-image-service.ts';
import type { ServerLogger } from '../log.ts';
import { isoCodesOfCountryIds } from '../maps/countries.ts';
import type { BotToolApiServer } from './api.ts';
import { cleanupBotHandle, type ActiveBotHandle } from './process.ts';
import { dispatchObserveThumbs, makeThumb } from './thumbs.ts';

interface FakeIds {
  matchId: string;
  gen: number;
  roundNumber: number;
  slotId: string;
}

type Dispatch = (event: EngineEvent) => void;

function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

/** A finding for step `turn`, as the queue would attach it to the previous step. */
function dispatchFinding(
  dispatch: Dispatch,
  ids: FakeIds,
  turn: number,
  finding: string,
  extra: { shifts?: Shift[]; point?: { lat: number; lng: number } } = {},
): void {
  dispatch({
    type: 'bot_finding',
    matchId: ids.matchId,
    gen: ids.gen,
    roundNumber: ids.roundNumber,
    botId: ids.slotId,
    turn,
    findingState: 'recorded',
    finding,
    ...(extra.shifts ? { shifts: extra.shifts } : {}),
    ...(extra.point ? { currentGuess: extra.point } : {}),
  });
  if (extra.point) {
    dispatch({
      type: 'bot_guess_recorded',
      matchId: ids.matchId,
      gen: ids.gen,
      roundNumber: ids.roundNumber,
      botId: ids.slotId,
      finalized: false,
      guess: { ...extra.point, explanation: '' },
    });
  }
}

function finishFakeBot(
  ids: FakeIds,
  slot: BotSlotConfig,
  target: RoundTarget,
  dispatch: Dispatch,
  turn: number,
): void {
  const [iso] = isoCodesOfCountryIds([target.countryId]);
  const country =
    iso && /^[A-Z]{2}$/.test(iso)
      ? (new Intl.DisplayNames('en', { type: 'region' }).of(iso) ?? iso)
      : 'this region';
  const summary = `I saw road markings and terrain typical of ${country}, considered nearby alternatives and chose this point.`;
  const offset = slot.harness === 'claude' ? 0.4 : slot.harness === 'codex' ? -0.6 : 0.9;
  const guess: BotGuessData = {
    lat: clampLat(target.lat + offset),
    lng: target.lng + offset,
    explanation: summary,
    summary,
    quip: slot.personalityPreset === 'braggart' ? 'Too easy!' : 'Checking landmarks.',
  };
  dispatchFinding(
    dispatch,
    ids,
    turn,
    turn < 2
      ? `The signs and road markings in the frame support my guess: ${country}.`
      : `A step down the road revealed signs and markings that support my guess: ${country}.`,
    {
      shifts: [
        {
          version: country,
          effect: 'stronger',
          because: 'The signs matched the road markings.',
        },
      ],
    },
  );
  dispatch({
    type: 'bot_guess_recorded',
    matchId: ids.matchId,
    gen: ids.gen,
    roundNumber: ids.roundNumber,
    botId: slot.id,
    guess,
  });
  dispatch({
    type: 'bot_finished',
    matchId: ids.matchId,
    gen: ids.gen,
    roundNumber: ids.roundNumber,
    botId: slot.id,
    aborted: false,
    reason: 'Finished turn',
  });
}

interface FakeStep {
  turn: number;
  kind: 'look' | 'move';
  previous: { finding: string; shifts: Shift[]; point: { lat: number; lng: number } };
  hypothesis: string;
  params: NonNullable<Parameters<typeof makeThumb>[3]>['params'];
  render: () => ReturnType<BotImageService['getLookView']>;
}

/** One paid step: the previous step's finding and point first, then the frame, as the queue does. */
async function fakeStep(
  base: {
    ids: FakeIds;
    slot: BotSlotConfig;
    dispatch: Dispatch;
    turns: number;
    blinkExpired?: () => boolean;
    thumbIds: { matchId: string; gen: number; roundNumber: number };
  },
  step: FakeStep,
): Promise<void> {
  if (base.blinkExpired?.()) return;
  const { ids, slot, dispatch, thumbIds } = base;
  dispatchFinding(dispatch, ids, step.turn - 1, step.previous.finding, {
    shifts: step.previous.shifts,
    point: step.previous.point,
  });
  const view = await step.render();
  if (base.blinkExpired?.()) return;
  base.turns = step.turn;
  dispatch({ type: 'bot_turns_updated', ...thumbIds, botId: slot.id, turnsUsed: step.turn });
  dispatch({
    type: 'bot_thumb_added',
    ...thumbIds,
    botId: slot.id,
    thumb: makeThumb(step.turn, step.kind, view, {
      params: step.params,
      hypothesis: step.hypothesis,
    }),
  });
}

const pause = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms));

interface FakeSequenceOptions {
  ids: FakeIds;
  isStopped: () => boolean;
  moveEnabled?: boolean;
  blinkExpired?: () => boolean;
  slot: BotSlotConfig;
  target: RoundTarget;
  imageService: BotImageService;
  observePromise: Promise<void>;
  dispatch: Dispatch;
  stepDelayMs: number;
}

/**
 * Simulates a full journal without a CLI: observe, a look and a move (a second look when moves
 * are off, as in eval-bots), each with a reason and a finding, one shift of every effect, a
 * current point that moves, and a final summary.
 */
export async function runFakeBotSequence(opts: FakeSequenceOptions): Promise<void> {
  const { ids, isStopped, slot, target, observePromise, dispatch, stepDelayMs } = opts;
  await observePromise;
  if (isStopped()) return;

  const thumbIds = { matchId: ids.matchId, gen: ids.gen, roundNumber: ids.roundNumber };
  if (opts.blinkExpired?.()) {
    finishFakeBot(ids, slot, target, dispatch, 0);
    return;
  }
  const views = await opts.imageService.getObserveViews({ target, size: slot.imageSize });
  if (!opts.blinkExpired?.())
    dispatchObserveThumbs(dispatch, { ...thumbIds, botId: slot.id }, 0, views);
  await pause(stepDelayMs);
  if (isStopped()) return;

  if (target.nmpzFrame || opts.blinkExpired?.()) {
    finishFakeBot(ids, slot, target, dispatch, 0);
    return;
  }

  const base = { ids, slot, dispatch, thumbIds, turns: 0, blinkExpired: opts.blinkExpired };
  const near = (d: number) => ({ lat: clampLat(target.lat + d), lng: target.lng + d });
  const common = { ...target, size: slot.imageSize };

  // Step 1: look. Its call carries the finding about the observe frames and the first point.
  await fakeStep(base, {
    turn: 1,
    kind: 'look',
    previous: {
      finding:
        'The starting frames show the road and surrounding landscape. The climate looks different from nearby areas.',
      shifts: [
        {
          version: 'Another climate zone',
          effect: 'weaker',
          because: 'The vegetation does not match.',
        },
      ],
      point: near(1.5),
    },
    hypothesis:
      'I will zoom in on the road. Local markings would support my guess; different markings would weaken it.',
    params: { heading: 90, pitch: 0, fov: 60 },
    render: () => opts.imageService.getLookView({ ...common, heading: 90, pitch: 0, fov: 60 }),
  });
  await pause(stepDelayMs);
  if (isStopped()) return;

  // Step 2: move (or a second look when moves are off). Its call carries the finding about the
  // look and a point that has moved.
  const canMove = opts.moveEnabled !== false;
  await fakeStep(base, {
    turn: 2,
    kind: canMove ? 'move' : 'look',
    previous: {
      finding:
        'Zooming in revealed local markings and signs that rule out the neighbouring country.',
      shifts: [
        {
          version: 'Neighbouring country',
          effect: 'excluded',
          because: 'The signs have a different design.',
        },
      ],
      point: near(0.5),
    },
    hypothesis: canMove
      ? 'I will follow the road. Another sign could confirm or rule out my guess.'
      : 'I will look the other way. Another sign could confirm or rule out my guess.',
    params: canMove ? { heading: 0, step: 1 } : { heading: 270, pitch: 0, fov: 60 },
    render: () =>
      canMove
        ? opts.imageService.getMoveView({ ...common, heading: 0, step: 1 })
        : opts.imageService.getLookView({ ...common, heading: 270, pitch: 0, fov: 60 }),
  });
  await pause(stepDelayMs);
  if (!isStopped()) finishFakeBot(ids, slot, target, dispatch, base.turns);
}

/** Run simulated fake bot sequence with failure fallback and handle cleanup. */
export function startMonitoredFakeBot(opts: {
  matchId: string;
  gen: number;
  roundNumber: number;
  slot: BotSlotConfig;
  target: RoundTarget;
  moveEnabled?: boolean;
  blinkExpired?: () => boolean;
  imageService: BotImageService;
  observePromise: Promise<void>;
  dispatch: (event: EngineEvent) => void;
  stepDelayMs: number;
  api: BotToolApiServer;
  activeHandles: Map<string, ActiveBotHandle>;
  handle: ActiveBotHandle;
  logger?: ServerLogger;
}): void {
  const { slot, handle, dispatch, matchId, gen, roundNumber } = opts;
  opts.logger?.registerSecrets([], [handle.token]);
  opts.logger?.log('harness_start', {
    slotId: slot.id,
    harness: slot.harness,
    roundNumber,
    mode: 'fake',
  });
  void runFakeBotSequence({
    ids: { matchId, gen, roundNumber, slotId: slot.id },
    isStopped: () => handle.stopped,
    blinkExpired: opts.blinkExpired,
    ...(opts.moveEnabled !== undefined ? { moveEnabled: opts.moveEnabled } : {}),
    slot,
    target: opts.target,
    imageService: opts.imageService,
    observePromise: opts.observePromise,
    dispatch,
    stepDelayMs: opts.stepDelayMs,
  })
    .catch((err: unknown) => {
      if (handle.stopped) return;
      const tail = (err instanceof Error ? err.message : String(err)).slice(-300);
      dispatch({
        type: 'bot_finished',
        matchId,
        gen,
        roundNumber,
        botId: slot.id,
        aborted: true,
        reason: 'Simulation failed',
        diagnosticsTail: tail,
      });
    })
    .finally(() => {
      opts.logger?.log('harness_end', {
        slotId: slot.id,
        harness: slot.harness,
        roundNumber,
        mode: 'fake',
        aborted: handle.stopped,
      });
      cleanupBotHandle(opts.api, opts.activeHandles, handle);
    });
}
