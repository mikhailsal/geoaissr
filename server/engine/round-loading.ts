import { engine } from '../../shared/i18n/engine.ts';
import { resolvePlayStyle } from '../../shared/play-style.ts';
import { chooseNmpzDisplaySize, chooseNmpzFrameSize } from '../../shared/nmpz.ts';
import { PANO_LOAD_TIMEOUT_MS } from '../../shared/protocol.ts';
import { botStartProblem } from './bot-eligibility.ts';
import { ensureRoundCamera, roundCamera } from './camera.ts';
import { drawRevisit, onStartingRoster, revisitTarget } from './dejavu-match.ts';
import { clearCameraErrors } from './opening-view.ts';
import { getPlayingConnected } from './round-attendance.ts';
import { playingColors } from './seats.ts';
import type { ActiveRoundState, BotRoundState, EngineEffect, RoomState } from './types.ts';

function buildInitialBotsForRound(
  state: RoomState,
  nmpz: boolean,
): {
  bots: Record<string, BotRoundState>;
  enabledCount: number;
} {
  const duration = state.settings.roundDurationSec;
  const enabledBots = state.settings.bots.filter((b) => b.enabled && !botStartProblem(b, state));
  const colors = playingColors(state).bots;
  const bots: Record<string, BotRoundState> = {};
  for (const bot of enabledBots) {
    const { style } = resolvePlayStyle(bot, duration);
    bots[bot.id] = {
      ...(style === 'detective' ? { playStyle: style } : {}),
      slotId: bot.id,
      name: bot.name,
      color: colors.get(bot.id) ?? bot.color,
      harness: bot.harness,
      model: bot.model,
      moveLimit: nmpz ? 0 : bot.moveLimit,
      turnsUsed: 0,
      status: 'thinking',
      terminationReason: engine.en.running,
      firstGuessAt: null,
      lastGuessAt: null,
      guess: null,
      thumbs: [],
      journal: [],
      startedAt: null,
      finishedAt: null,
    };
  }
  return { bots, enabledCount: enabledBots.length };
}

export function createLoadingStateForRound(
  state: RoomState,
  roundNumber: number,
  now: number,
  manualRetry = false,
): { nextState: RoomState; effects: EngineEffect[] } {
  state = drawRevisit(ensureRoundCamera(state, roundNumber), manualRetry, roundNumber);
  const humanGuesses: ActiveRoundState['humanGuesses'] = {};
  const nextPlayers: RoomState['players'] = {};
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p) continue;
    const isSpectator = Boolean(p.leftRoom) || !onStartingRoster(state, p);
    nextPlayers[id] = { ...clearCameraErrors(p), isSpectator, panoLoaded: false };
    if (isSpectator) continue;
    humanGuesses[id] = { pin: null, confirmed: false, confirmedAt: null };
  }

  const nmpz = !!roundCamera(state, roundNumber).nmpz;
  const { bots, enabledCount } = buildInitialBotsForRound(state, nmpz);

  const nextGen = state.gen + 1;
  const active: ActiveRoundState = {
    roundNumber,
    startedLoadingAt: now,
    startImagesReady: false,
    startImagesReadyAt: null,
    countdownStartsAt: null,
    target: null,
    roundStartedAt: null,
    roundDeadlineAt: null,
    endsAt: null,
    allHumansConfirmedAt: null,
    humanGuesses,
    bots,
  };

  const nextState: RoomState = {
    ...state,
    gen: nextGen,
    phase: 'ROUND_LOADING',
    roundNumber,
    players: nextPlayers,
    loadingOrActive: active,
    results: null,
  };

  if (state.phase === 'LOBBY' && state.settings.winCondition === 'damage') {
    nextState.damageIds = [
      ...Object.keys(humanGuesses),
      ...Object.keys(bots),
      ...(state.ghosts ?? []).map((g) => g.id),
    ];
  }
  return {
    nextState,
    effects: preparationEffects(nextState, enabledCount > 0, nmpz, manualRetry, now),
  };
}

function preparationEffects(
  state: RoomState,
  withBots: boolean,
  nmpz: boolean,
  manualRetry: boolean,
  now: number,
): EngineEffect[] {
  const { gen, roundNumber, matchId, settings, dejavu } = state;
  const viewers = getPlayingConnected(state);
  const viewports = nmpz ? viewers.map((p) => p.viewport) : null;
  return [
    {
      type: 'prepare_round',
      matchId,
      gen,
      roundNumber,
      map: settings.map,
      region: settings.region,
      excludeCountryIds: dejavu ? [] : [...state.usedCountryIds],
      withBots,
      ...(dejavu?.pending && { revisit: revisitTarget(dejavu.pending) }),
      ...(viewports && {
        nmpzSize: chooseNmpzFrameSize(viewports),
        nmpzDisplaySize: chooseNmpzDisplaySize(viewports),
        nmpzViewers: viewers.map((p) => p.id),
        ...(manualRetry && { manualRetry }),
      }),
    },
    {
      type: 'schedule_pano_timeout',
      matchId,
      gen,
      atMs: now + PANO_LOAD_TIMEOUT_MS,
    },
  ];
}
