import { engine } from '../../shared/i18n/engine.ts';
import { finishMatch } from './final.ts';
import { clearCameraErrors, manualConfirmation, pinChangedAt } from './opening-view.ts';
import { blinkDeadline, roundCamera } from './camera.ts';
import { playingHumansInRound } from './seats.ts';
import { normalizeLongitude } from '../../shared/bot-tools.ts';
import { appendGuessPoint } from '../../shared/guess-trail.ts';
import { COUNTDOWN_MS, PANO_LOAD_TIMEOUT_MS, ROUND_INTRO_MS } from '../../shared/protocol.ts';
import { deadlineEffects, pushedDeadline, startGhostClock } from './ghost-clock.ts';
import { matchProgress } from './goals.ts';
import { finishActiveRoundToResults } from './results.ts';
import type {
  ActiveRoundState,
  BotRoundState,
  EngineEffect,
  EngineEvent,
  ReduceOutput,
  RoomState,
} from './types.ts';
import { getPlayingConnected, seatSpectatorsInEmptyLoadingRound } from './round-attendance.ts';

export { COUNTDOWN_MS, maybeStartCountdown };

export { createLoadingStateForRound } from './round-loading.ts';

function areAllPlayingHumansPanoReady(state: RoomState): boolean {
  const playingConnected = getPlayingConnected(state);
  return playingConnected.length > 0 && playingConnected.every((p) => p.panoLoaded);
}

function schedulePanoTimeout(state: RoomState, atMs: number): EngineEffect {
  return { type: 'schedule_pano_timeout', matchId: state.matchId, gen: state.gen, atMs };
}

function maybeStartCountdown(room: RoomState, now: number, forceTimeout: boolean): ReduceOutput {
  const state = seatSpectatorsInEmptyLoadingRound(room, now);
  const active = state.loadingOrActive;
  if (state.phase !== 'ROUND_LOADING' || !active || !active.target || active.prepError) {
    return { state, effects: [] };
  }
  if (active.revisitCheck === 'pending' && forceTimeout) {
    return {
      state: { ...state, loadingOrActive: { ...active, revisitCheck: 'elapsed' } },
      effects: [],
    };
  }
  if (
    active.countdownStartsAt !== null ||
    (active.revisitCheck && active.revisitCheck !== 'done')
  ) {
    return { state, effects: [] };
  }
  if (getPlayingConnected(state).length === 0) {
    return { state, effects: [] };
  }
  const freshWait = state.settings.pauseEveryRounds !== 1 && active.startImagesReadyAt === null;
  const timedOut =
    !freshWait &&
    (forceTimeout || now - (active.startImagesReadyAt ?? now) >= PANO_LOAD_TIMEOUT_MS);
  if (!areAllPlayingHumansPanoReady(state) && !timedOut) {
    if (!freshWait && state === room) return { state, effects: [] };
    return {
      state: { ...state, loadingOrActive: { ...active, startImagesReadyAt: now } },
      effects: [schedulePanoTimeout(state, now + PANO_LOAD_TIMEOUT_MS)],
    };
  }
  const countdownStartsAt = Math.max(
    now,
    active.startedLoadingAt + (state.timing?.roundIntroMs ?? ROUND_INTRO_MS),
  );
  const nextActive: ActiveRoundState = { ...active, countdownStartsAt };
  return {
    state: { ...state, loadingOrActive: nextActive },
    effects: [
      {
        type: 'schedule_countdown',
        matchId: state.matchId,
        gen: state.gen,
        atMs: countdownStartsAt + (state.timing?.countdownMs ?? COUNTDOWN_MS),
      },
    ],
  };
}

export function handleRoundPrepared(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'round_prepared' }>,
  now: number,
): ReduceOutput {
  if (
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    state.phase !== 'ROUND_LOADING' ||
    !state.loadingOrActive ||
    event.roundNumber !== state.roundNumber
  ) {
    return { state, effects: [] };
  }

  if (state.dejavu && state.settings.winCondition === 'damage' && matchProgress(state).complete) {
    return finishMatch(state, now, [{ type: 'clear_round_images' }]);
  }

  const nextUsed =
    state.dejavu || state.usedCountryIds.includes(event.target.countryId)
      ? state.usedCountryIds
      : [...state.usedCountryIds, event.target.countryId];
  const manual = state.settings.pauseEveryRounds === 1;
  const readyAt = manual || getPlayingConnected(state).length > 0 ? now : null;
  const nextActive: ActiveRoundState = {
    ...state.loadingOrActive,
    target: event.target,
    startImagesReady: true,
    startImagesReadyAt: readyAt,
    prepError: undefined,
  };

  const updatedState: RoomState = {
    ...state,
    usedCountryIds: nextUsed,
    loadingOrActive: nextActive,
  };
  const countdownOut = maybeStartCountdown(updatedState, now, false);
  return {
    state: countdownOut.state,
    effects: [
      ...(manual ? startRoundBots(state, nextActive) : []),
      ...(readyAt === null ? [] : [schedulePanoTimeout(state, readyAt + PANO_LOAD_TIMEOUT_MS)]),
      ...countdownOut.effects,
    ],
  };
}

export function handlePanoLoadedInRound(
  state: RoomState,
  playerId: string,
  roundNumber: number,
  now: number,
): ReduceOutput {
  const player = state.players[playerId];
  if (!player) return { state, effects: [], ack: 'forbidden' };
  if (
    state.dejavu &&
    state.phase === 'ROUND_LOADING' &&
    (!state.loadingOrActive?.target || !state.loadingOrActive.humanGuesses[playerId])
  )
    return { state, effects: [], ack: 'not_in_round' };
  const clearedPlayer = state.roundNumber === roundNumber ? clearCameraErrors(player) : player;
  if (state.phase === 'ROUND_LOADING' && state.roundNumber === roundNumber) {
    const nextPlayers = {
      ...state.players,
      [playerId]: { ...clearedPlayer, panoLoaded: true },
    };
    return maybeStartCountdown({ ...state, players: nextPlayers }, now, false);
  }
  if (clearedPlayer !== player) {
    return {
      state: { ...state, players: { ...state.players, [playerId]: clearedPlayer } },
      effects: [],
      ack: 'ok',
    };
  }
  return { state, effects: [], ack: 'ok' };
}

function startRoundBots(state: RoomState, active: ActiveRoundState): EngineEffect[] {
  const bots = state.settings.bots.filter((bot) => active.bots[bot.id] !== undefined);
  if (!bots.length) return [];
  const { matchId, gen, roundNumber } = state;
  return [
    {
      type: 'start_bot_processes',
      matchId,
      gen,
      roundNumber,
      bots,
      replyLanguage: state.settings.replyLanguage,
      moveEnabled: roundCamera(state).moveEnabled,
    },
  ];
}

export function resetAutomaticCountdownIfEmpty(state: RoomState, now: number): ReduceOutput {
  const active = state.loadingOrActive;
  if (
    state.settings.pauseEveryRounds === 1 ||
    !active?.target ||
    getPlayingConnected(state).length > 0
  ) {
    return maybeStartCountdown(state, now, false);
  }
  const parked = {
    ...state,
    loadingOrActive: { ...active, countdownStartsAt: null, startImagesReadyAt: null },
  };
  const resumed = maybeStartCountdown(parked, now, false);
  // Replacing the readiness timer also clears any countdown from the departed player.
  if (resumed.effects.length || active.countdownStartsAt === null) return resumed;
  return {
    state: resumed.state,
    effects: [schedulePanoTimeout(state, now + PANO_LOAD_TIMEOUT_MS)],
  };
}

function activateBots(
  state: RoomState,
  active: ActiveRoundState,
  now: number,
  roundDeadlineAt: number,
) {
  const updatedBots: Record<string, BotRoundState> = {};
  const effects: EngineEffect[] = [
    ...(state.settings.pauseEveryRounds === 1 ? [] : startRoundBots(state, active)),
    {
      type: 'release_bot_observe',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: state.roundNumber,
    },
    {
      type: 'schedule_deadline',
      matchId: state.matchId,
      gen: state.gen,
      kind: 'round',
      atMs: roundDeadlineAt,
    },
  ];

  for (const [botId, botState] of Object.entries(active.bots)) {
    const slot = state.settings.bots.find((b) => b.id === botId);
    const budgetSec = Math.min(
      state.settings.roundDurationSec,
      slot?.budgetSec ?? state.settings.roundDurationSec,
    );
    const botDeadline = now + budgetSec * 1000;
    updatedBots[botId] = { ...botState, startedAt: botState.startedAt ?? now };
    if (botDeadline < roundDeadlineAt && botState.status === 'thinking') {
      effects.push({
        type: 'schedule_deadline',
        matchId: state.matchId,
        gen: state.gen,
        kind: 'bot_budget',
        botId,
        atMs: botDeadline,
      });
    }
  }

  return { updatedBots, effects };
}

export function handleCountdownDone(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'countdown_done' }>,
  now: number,
): ReduceOutput {
  if (
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    state.phase !== 'ROUND_LOADING' ||
    state.loadingOrActive?.prepError ||
    (state.loadingOrActive?.revisitCheck && state.loadingOrActive.revisitCheck !== 'done') ||
    !state.loadingOrActive
  ) {
    return { state, effects: [] };
  }
  const active = state.loadingOrActive;
  if (
    state.settings.pauseEveryRounds !== 1 &&
    (active.countdownStartsAt === null || getPlayingConnected(state).length === 0)
  ) {
    return { state, effects: [] };
  }
  const roundDeadlineAt = now + state.settings.roundDurationSec * 1000;

  const { updatedBots, effects } = activateBots(state, active, now, roundDeadlineAt);
  const clock = startGhostClock(
    {
      ...state,
      phase: 'ROUND_ACTIVE',
      loadingOrActive: {
        ...active,
        roundStartedAt: now,
        blinkEndsAt: blinkDeadline(state, now),
        roundDeadlineAt,
        endsAt: roundDeadlineAt,
        bots: updatedBots,
      },
    },
    now,
  );
  // A confirmation recorded at zero replaces the nominal timer before it is armed.
  const initial =
    clock.state.loadingOrActive?.endsAt === roundDeadlineAt
      ? effects
      : effects.filter((effect) => effect.type !== 'schedule_deadline' || effect.kind !== 'round');
  return { state: clock.state, effects: [...initial, ...clock.effects] };
}

export function checkAllHumansConfirmedAndBotsState(
  state: RoomState,
  now: number,
  confirmation?: { kind: 'human' | 'bot'; id: string },
): ReduceOutput {
  const active = state.loadingOrActive;
  if (
    state.phase !== 'ROUND_ACTIVE' ||
    !active ||
    active.roundStartedAt === null ||
    active.roundDeadlineAt === null
  ) {
    return { state, effects: [] };
  }

  const playingHumans = playingHumansInRound(state, active);
  const allConfirmed =
    playingHumans.length > 0 &&
    playingHumans.every((p) => active.humanGuesses[p.id]?.confirmed === true);

  const currentEnd = active.endsAt ?? active.roundDeadlineAt;
  const canPush =
    confirmation &&
    now < currentEnd &&
    (confirmation.kind === 'human' || state.settings.allowBotPush);
  const deadline = canPush
    ? pushedDeadline(state, confirmation.id, now, active.roundDeadlineAt)
    : active.roundDeadlineAt;
  const finished =
    allConfirmed && !Object.values(active.bots).some((bot) => bot.status === 'thinking');
  const startBotWait = allConfirmed && !finished && active.allHumansConfirmedAt === null;
  const waitingUntil = startBotWait
    ? Math.max(now + state.settings.aiWaitWindowSec * 1000, active.roundStartedAt + 60_000)
    : currentEnd;
  const endsAt = Math.min(currentEnd, deadline, waitingUntil);

  // Snapshot the last push even when no real player remains to wait for it.
  // The waiting window is not a cut to the round's original allowance.
  const next =
    !startBotWait && deadline === active.roundDeadlineAt
      ? state
      : {
          ...state,
          loadingOrActive: {
            ...active,
            allHumansConfirmedAt: startBotWait ? now : active.allHumansConfirmedAt,
            roundDeadlineAt: deadline,
            endsAt,
          },
        };
  if (finished) {
    return finishActiveRoundToResults(next, now, engine.en.everyoneFinished);
  }
  if (startBotWait && endsAt <= now) {
    return finishActiveRoundToResults(next, now, engine.en.waitExpired);
  }
  return {
    state: next,
    effects:
      startBotWait || endsAt < currentEnd ? deadlineEffects(state, endsAt, allConfirmed) : [],
  };
}

export function handleActivePinOrGuess(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'set_pin' | 'submit_guess' }>,
  now: number,
): ReduceOutput {
  const active = state.loadingOrActive;
  if (state.phase !== 'ROUND_ACTIVE' || !active || event.roundNumber !== state.roundNumber) {
    return { state, effects: [], ack: 'round_over' };
  }
  const player = state.players[event.playerId];
  const guess = active.humanGuesses[event.playerId];
  if (!player || player.isSpectator || !guess) {
    return { state, effects: [], ack: 'forbidden' };
  }
  if (guess.confirmed) {
    return { state, effects: [], ack: 'already_confirmed' };
  }
  if (
    !Number.isFinite(event.lat) ||
    event.lat < -90 ||
    event.lat > 90 ||
    !Number.isFinite(event.lng)
  ) {
    return { state, effects: [], ack: 'invalid' };
  }
  const cleanCoords = { lat: event.lat, lng: normalizeLongitude(event.lng) };
  // The map remains editable while the round is closing. A late confirmation updates the pin
  // without cutting off the other players' last moves.
  const shownEnd = active.endsAt ?? active.roundDeadlineAt;
  const asPin = event.type === 'set_pin' || (shownEnd !== null && now >= shownEnd);
  const nextGuess = {
    ...guess,
    pin: cleanCoords,
    pinSince: pinChangedAt(guess, cleanCoords, now),
    trail: appendGuessPoint(guess.trail ?? [], cleanCoords),
    ...(!asPin && manualConfirmation(state, active, now)),
  };

  const updatedState: RoomState = {
    ...state,
    loadingOrActive: {
      ...active,
      humanGuesses: { ...active.humanGuesses, [event.playerId]: nextGuess },
    },
  };
  if (asPin) return { state: updatedState, effects: [], ack: 'ok' };
  const confirmation = { kind: 'human', id: event.playerId } as const;
  return { ...checkAllHumansConfirmedAndBotsState(updatedState, now, confirmation), ack: 'ok' };
}
