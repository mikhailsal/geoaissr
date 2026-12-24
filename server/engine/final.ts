import { exhausted } from './dejavu-match.ts';
import { forfeitDamage, isLastRound } from './goals.ts';
import { planMixedCamera } from './camera.ts';
import { playingColors } from './seats.ts';
import { DISCONNECTED_GUEST_GRACE_MS } from '../../shared/protocol.ts';
import type {
  EngineEffect,
  EngineEvent,
  FinalMatchState,
  ReduceOutput,
  RoomState,
} from './types.ts';

/** The disconnected seat has already been copied. Active play and previews still run to completion. */
export function applyForfeit(
  state: RoomState,
  playerId: string,
  now: number,
): ReduceOutput | undefined {
  if (state.settings.winCondition !== 'damage') return;
  // With no next draw, scoring has already decided completion or exhaustion.
  if (state.phase === 'ROUND_RESULTS' && exhausted(state, state.roundNumber + 1)) return;
  forfeitDamage(state, playerId);
  return finishForfeitIfDecided(state, now);
}

/** A prepared target can still vanish while the server checks a browser miss. */
export function finishForfeitIfDecided(state: RoomState, now: number): ReduceOutput | undefined {
  if (state.settings.winCondition !== 'damage') return;
  if (state.dejavu && state.phase === 'ROUND_LOADING') {
    const active = state.loadingOrActive;
    if (!active?.target || (active.revisitCheck && active.revisitCheck !== 'done')) return;
  }
  const waiting = state.phase === 'ROUND_RESULTS' && state.results?.awaitingPlayers;
  if ((state.phase === 'ROUND_LOADING' || waiting) && isLastRound(state)) {
    return finishMatch(state, now, [
      { type: 'stop_all_bots', reason: 'партия завершена' },
      { type: 'clear_round_images' },
    ]);
  }
}

export function finalForViewer(state: RoomState, viewerId: string): FinalMatchState | undefined {
  if (state.phase === 'FINAL') return state;
  if (state.phase === 'LOBBY' && state.players[viewerId]?.finalViewerId !== undefined) {
    return state.previousFinal;
  }
  return undefined;
}

/** Drop the replay and its images when there is nobody left who can see it. */
export function releaseUnreadFinal(out: ReduceOutput): ReduceOutput {
  if (!out.state.previousFinal || Object.values(out.state.players).some((p) => p.finalViewerId)) {
    return out;
  }
  return {
    ...out,
    state: { ...out.state, previousFinal: undefined },
    effects: [...out.effects, { type: 'clear_thumbs' }],
  };
}

export function handleEndMatch(state: RoomState, playerId: string, now: number): ReduceOutput {
  if (!state.players[playerId]?.isHost) return { state, effects: [], ack: 'forbidden' };
  if (state.phase === 'LOBBY' || state.phase === 'FINAL') {
    return { state, effects: [], ack: 'invalid' };
  }

  // Keep the current generation alive through late-pin grace and socket collection.
  const active = state.loadingOrActive;
  const shownEnd = active?.endsAt ?? active?.roundDeadlineAt;
  if (state.phase === 'ROUND_ACTIVE' && active && shownEnd != null && now >= shownEnd) {
    if (active.endMatchAfterScoring) return { state, effects: [], ack: 'ok' };
    return {
      state: { ...state, loadingOrActive: { ...active, endMatchAfterScoring: true } },
      effects: [],
      ack: 'ok',
    };
  }

  return {
    ...finishMatch(state, now, [
      { type: 'stop_all_bots', reason: 'партия завершена хостом' },
      { type: 'clear_round_images' },
    ]),
    ack: 'ok',
  };
}

/** Scored rounds already retain their palette. An interrupted round may have new seats. */
function freezeRoundColors(state: RoomState): RoomState {
  if (!state.loadingOrActive) return state;
  const { humans } = playingColors(state);
  const players = { ...state.players };
  for (const id of Object.keys(state.loadingOrActive.humanGuesses)) {
    const player = players[id];
    if (player && !player.isSpectator) players[id] = { ...player, finalColor: humans.get(id) };
  }
  return { ...state, players };
}

export function finishMatch(state: RoomState, now: number, effects: EngineEffect[]): ReduceOutput {
  if (state.dejavu)
    state = {
      ...state,
      ghostViewerProfiles: state.ghostMode ? Object.values(state.dejavu.profiles) : undefined,
      dejavu: undefined,
      ghostPlan: undefined,
      ghostDraw: undefined,
    };
  state = freezeRoundColors(state);
  if (state.playedRounds.length > 0) {
    effects.push({ type: 'append_match_record', match: state, endedAt: now });
  }

  return {
    state: {
      ...state,
      gen: state.gen + 1,
      phase: 'FINAL',
      loadingOrActive: null,
      results: null,
    },
    effects,
  };
}

/** An unavailable panorama is not a round, even if someone left during preparation. */
export function finishExhausted(state: RoomState, now: number): ReduceOutput {
  const roundNumber = state.playedRounds.length;
  const forfeits =
    state.damageForfeits &&
    Object.entries(state.damageForfeits).filter(([, leave]) => leave.roundNumber <= roundNumber);
  const stopped: RoomState = {
    ...state,
    roundNumber,
    loadingOrActive: null,
    damageForfeits: forfeits && Object.fromEntries(forfeits),
    stopReason: 'Общие панорамы «Дежавю» закончились. Партия завершена без победителя.',
  };
  return finishMatch(stopped, now, [
    { type: 'stop_all_bots', reason: 'партия завершена' },
    { type: 'clear_round_images' },
  ]);
}

export function handlePlayAgain(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'play_again' }>,
  now: number,
): ReduceOutput {
  const player = state.players[event.playerId];
  if (!player?.connected) return { state, effects: [], ack: 'forbidden' };
  const final = finalForViewer(state, player.id);
  if (!final || event.gen !== final.gen) return { state, effects: [], ack: 'invalid' };
  if (state.phase === 'FINAL') return openLobby(state, player.id, now);

  return releaseUnreadFinal({
    state: {
      ...state,
      players: { ...state.players, [player.id]: { ...player, finalViewerId: undefined } },
    },
    effects: [],
    ack: 'ok',
  });
}

function openLobby(state: RoomState, returningPlayerId: string, now: number): ReduceOutput {
  const resetPlayers: RoomState['players'] = {};
  const resetPlayerOrder: string[] = [];
  const seatEffects: EngineEffect[] = [];
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p || p.leftRoom) continue;
    if (!p.isHost && !p.connected && p.disconnectedAt !== undefined) {
      const expiresAt = p.disconnectedAt + DISCONNECTED_GUEST_GRACE_MS;
      if (expiresAt <= now) continue;
      seatEffects.push({ type: 'schedule_guest_seat_expiry', playerId: id, atMs: expiresAt });
    }
    resetPlayerOrder.push(id);
    resetPlayers[id] = {
      ...p,
      finalColor: undefined,
      finalViewerId: id === returningPlayerId ? undefined : id,
      isSpectator: false,
      panoLoaded: false,
      mapsError: undefined,
      totalScore: 0,
      answeredRounds: 0,
      totalDistanceKm: 0,
    };
  }

  const { gen, settings, players, playerOrder, roundNumber, playedRounds, humanVsAiTotal } = state;
  return releaseUnreadFinal({
    state: {
      ...state,
      cameraSchedule: planMixedCamera(settings),
      ghostMode: undefined,
      ghostViewerProfiles: undefined,
      ghosts: undefined,
      previousFinal: {
        ghostMode: state.ghostMode,
        ghostViewerProfiles: state.ghostViewerProfiles,
        ghosts: state.ghosts,
        stopReason: state.stopReason,
        cameraSchedule: state.cameraSchedule,
        damageIds: state.damageIds,
        damageForfeits: state.damageForfeits,
        gen,
        settings,
        players,
        playerOrder,
        roundNumber,
        playedRounds,
        humanVsAiTotal,
      },
      gen: state.gen + 1,
      dejavu: undefined,
      stopReason: undefined,
      damageIds: undefined,
      damageForfeits: undefined,
      matchStartedAt: null,
      phase: 'LOBBY',
      players: resetPlayers,
      playerOrder: resetPlayerOrder,
      usedCountryIds: [],
      roundNumber: 0,
      loadingOrActive: null,
      results: null,
      playedRounds: [],
      humanVsAiTotal: { humans: 0, ai: 0 },
    },
    effects: seatEffects,
    ack: 'ok',
  });
}
