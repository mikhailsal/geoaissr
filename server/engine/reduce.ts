import { planMixedCamera } from './camera.ts';
import { handleLobbyReady } from './lobby-readiness.ts';
import { handleProfileAction } from './profile.ts';
import { handleBotAccounting } from './bot-accounting.ts';
import { applyForfeit, handleEndMatch, handlePlayAgain, releaseUnreadFinal } from './final.ts';
import {
  handleAddBot,
  handleApplyBotPreset,
  handleCopyBot,
  handlePlayerJoinOrReclaim,
  handleRemoveBot,
  handleUpdateBot,
  handleUpdateLobby,
} from './lobby.ts';
import { handleNextRound, handleResultsDeadline, resumeAutomaticResults } from './pacing.ts';
import { closeThinkingBot, finishActiveRoundToResults } from './results.ts';
import {
  checkAllHumansConfirmedAndBotsState,
  createLoadingStateForRound,
  handleActivePinOrGuess,
  handleCountdownDone,
  handlePanoLoadedInRound,
  handleRoundPrepared,
  maybeStartCountdown,
  resetAutomaticCountdownIfEmpty,
} from './round.ts';
import { addFindingToJournal, addThumbToJournal, patchJournalStep } from './journal.ts';
import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';
import { computeStartBlockedReasons } from './view.ts';
import { DISCONNECTED_GUEST_GRACE_MS } from '../../shared/protocol.ts';

function removePlayer(state: RoomState, playerId: string): RoomState {
  const { [playerId]: _removed, ...players } = state.players;
  return {
    ...state,
    players,
    playerOrder: state.playerOrder.filter((id) => id !== playerId),
    lobbyReadyIds: state.lobbyReadyIds?.filter((id) => id !== playerId),
  };
}

function handlePlayerDisconnect(
  state: RoomState,
  { playerId, explicitLeave }: Extract<EngineEvent, { type: 'player_disconnect' }>,
  now: number,
): ReduceOutput {
  const existing = state.players[playerId];
  if (!existing) return { state, effects: [] };
  const leftRoom = explicitLeave && !existing.isHost;
  if (leftRoom && state.phase === 'LOBBY') {
    return releaseUnreadFinal({
      state: removePlayer(state, playerId),
      effects: [{ type: 'cancel_guest_seat_expiry', playerId }],
    });
  }
  if (!existing.connected && !leftRoom) return { state, effects: [] };
  const clearPano = state.phase === 'ROUND_LOADING' && state.settings.pauseEveryRounds !== 1;
  const nextState: RoomState = {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...existing,
        connected: false,
        disconnectedAt: now,
        leftRoom,
        panoLoaded: !clearPano && existing.panoLoaded,
      },
    },
  };
  const finished = leftRoom && applyForfeit(nextState, playerId, now);
  if (finished) return finished;
  if (nextState.phase === 'LOBBY' && !existing.isHost) {
    return {
      state: nextState,
      effects: [
        {
          type: 'schedule_guest_seat_expiry',
          playerId,
          atMs: now + DISCONNECTED_GUEST_GRACE_MS,
        },
      ],
    };
  }
  if (nextState.phase === 'ROUND_LOADING') return resetAutomaticCountdownIfEmpty(nextState, now);
  if (leftRoom && nextState.phase === 'ROUND_ACTIVE')
    return checkAllHumansConfirmedAndBotsState(nextState, now);
  return { state: nextState, effects: [] };
}

function handleGuestSeatExpiry(state: RoomState, playerId: string, now: number): ReduceOutput {
  const player = state.players[playerId];
  if (
    state.phase !== 'LOBBY' ||
    !player ||
    player.isHost ||
    player.connected ||
    player.disconnectedAt === undefined ||
    now < player.disconnectedAt + DISCONNECTED_GUEST_GRACE_MS
  ) {
    return { state, effects: [] };
  }
  return releaseUnreadFinal({ state: removePlayer(state, playerId), effects: [] });
}

function handleReleaseGuestSeat(
  state: RoomState,
  playerId: string,
  targetPlayerId: string,
): ReduceOutput {
  const target = state.players[targetPlayerId];
  if (state.phase !== 'LOBBY' || !state.players[playerId]?.isHost) {
    return { state, effects: [], ack: 'forbidden' };
  }
  if (!target || target.isHost || target.connected) return { state, effects: [], ack: 'invalid' };
  return releaseUnreadFinal({
    state: removePlayer(state, targetPlayerId),
    effects: [{ type: 'cancel_guest_seat_expiry', playerId: targetPlayerId }],
    ack: 'ok',
  });
}

function handleStartMatch(
  state: RoomState,
  { playerId, confirmedReaders, legacyLobby }: Extract<EngineEvent, { type: 'start_match' }>,
  now: number,
): ReduceOutput {
  const host = state.players[playerId];
  if (!host?.isHost) return { state, effects: [], ack: 'forbidden' };
  if (state.phase !== 'LOBBY' || host.finalViewerId) return { state, effects: [], ack: 'invalid' };
  if (computeStartBlockedReasons(state).length > 0) {
    return { state, effects: [], ack: 'invalid' };
  }
  if (confirmedReaders && confirmedReaders.gen !== state.gen) {
    return { state, effects: [], ack: 'invalid' };
  }
  const unconfirmed = Object.values(state.players).some(
    (p) =>
      p.connected &&
      (p.finalViewerId || (!legacyLobby && !p.isHost && !state.lobbyReadyIds?.includes(p.id))) &&
      !confirmedReaders?.playerIds.includes(p.id),
  );
  if (unconfirmed) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const freshState: RoomState = {
    ...state,
    previousFinal: undefined,
    lobbyReadyIds: undefined,
    players: state.previousFinal
      ? Object.fromEntries(
          Object.entries(state.players).map(([id, p]) => [id, { ...p, finalViewerId: undefined }]),
        )
      : state.players,
    cameraSchedule: planMixedCamera(state.settings, state),
    matchStartedAt: new Date(now).toISOString(),
    usedCountryIds: [],
    playedRounds: [],
    humanVsAiTotal: { humans: 0, ai: 0 },
    matchWriteError: undefined,
    tunnel: { ...state.tunnel, changedSinceStart: false },
  };
  const next = createLoadingStateForRound(freshState, 1, now);
  return {
    state: next.nextState,
    effects: state.previousFinal ? [{ type: 'clear_thumbs' }, ...next.effects] : next.effects,
    ack: 'ok',
  };
}

function handleBotEvent(state: RoomState, event: EngineEvent, now: number): ReduceOutput {
  const active = state.loadingOrActive;
  const allowDuringLoading = state.phase === 'ROUND_LOADING';
  if ((state.phase !== 'ROUND_ACTIVE' && !allowDuringLoading) || !active) {
    return { state, effects: [] };
  }
  if (
    event.type !== 'bot_turns_updated' &&
    event.type !== 'bot_thumb_added' &&
    event.type !== 'bot_guess_recorded' &&
    event.type !== 'bot_finding' &&
    event.type !== 'bot_step_patched' &&
    event.type !== 'bot_isolation_unconfirmed' &&
    event.type !== 'bot_finished'
  ) {
    return { state, effects: [] };
  }
  if (
    event.matchId !== state.matchId ||
    event.gen !== state.gen ||
    event.roundNumber !== state.roundNumber
  ) {
    return { state, effects: [] };
  }
  const bot = active.bots[event.botId];
  if (!bot || bot.status !== 'thinking') return { state, effects: [] };

  let updatedBot = bot;
  const atMs = Math.max(0, now - (active.roundStartedAt ?? now));
  if (event.type === 'bot_turns_updated') {
    updatedBot = { ...bot, turnsUsed: event.turnsUsed };
  } else if (event.type === 'bot_thumb_added') {
    const journal = addThumbToJournal(bot.journal ?? [], event.thumb, atMs);
    updatedBot = { ...bot, thumbs: [...bot.thumbs, event.thumb], journal };
  } else if (event.type === 'bot_step_patched') {
    const journal = patchJournalStep(bot.journal ?? [], event.turn, event.patch, atMs);
    updatedBot = { ...bot, journal };
  } else if (event.type === 'bot_finding') {
    updatedBot = { ...bot, journal: addFindingToJournal(bot.journal ?? [], event) };
  } else if (event.type === 'bot_isolation_unconfirmed') {
    updatedBot = { ...bot, isolationUnconfirmed: true };
  } else if (event.type === 'bot_guess_recorded') {
    if (bot.guessFinalized) return { state, effects: [] };
    updatedBot = {
      ...bot,
      firstGuessAt: bot.firstGuessAt ?? now,
      lastGuessAt: now,
      guess: event.guess,
      guessFinalized: event.finalized ?? true,
    };
  } else {
    updatedBot = {
      ...bot,
      status: event.aborted ? 'aborted' : 'done',
      abortReason: event.aborted ? event.reason : undefined,
      terminationReason: event.reason,
      diagnosticsTail: event.diagnosticsTail,
      finishedAt: now,
    };
  }

  const nextState: RoomState = {
    ...state,
    loadingOrActive: {
      ...active,
      bots: { ...active.bots, [event.botId]: updatedBot },
    },
  };
  if (event.type === 'bot_finished') {
    return checkAllHumansConfirmedAndBotsState(nextState, now);
  }
  if (event.type === 'bot_guess_recorded' && event.finalized !== false) {
    return checkAllHumansConfirmedAndBotsState(nextState, now, 'bot');
  }
  return { state: nextState, effects: [] };
}

function handleDeadlineTick(
  state: RoomState,
  event: Extract<EngineEvent, { type: 'deadline_tick' }>,
  now: number,
): ReduceOutput {
  if (event.matchId !== state.matchId || event.gen !== state.gen) return { state, effects: [] };
  if (event.kind === 'results') return handleResultsDeadline(state, now);
  if (state.phase !== 'ROUND_ACTIVE' || !state.loadingOrActive) return { state, effects: [] };
  if (event.kind === 'round') {
    return finishActiveRoundToResults(state, now, 'истекло время раунда');
  }
  if (event.kind === 'wait') {
    return finishActiveRoundToResults(state, now, 'истекло окно ожидания ИИ');
  }
  const botId = event.botId;
  const bot = botId ? state.loadingOrActive.bots[botId] : undefined;
  if (!botId || !bot || bot.status !== 'thinking') return { state, effects: [] };
  const nextState: RoomState = {
    ...state,
    loadingOrActive: {
      ...state.loadingOrActive,
      bots: {
        ...state.loadingOrActive.bots,
        [botId]: closeThinkingBot(bot, now, {
          abort: 'истек бюджет времени бота',
          termination: 'истек бюджет времени',
        }),
      },
    },
  };
  const checked = checkAllHumansConfirmedAndBotsState(nextState, now);
  return {
    state: checked.state,
    effects: [
      {
        type: 'stop_bot_process',
        matchId: state.matchId,
        gen: state.gen,
        botId,
        reason: 'budget_expired',
      },
      ...checked.effects,
    ],
  };
}

function wakeOnArrival(joined: ReduceOutput, now: number): ReduceOutput {
  if (joined.state.phase !== 'ROUND_LOADING') return resumeAutomaticResults(joined, now);
  const next = maybeStartCountdown(joined.state, now, false);
  return { ...joined, state: next.state, effects: [...joined.effects, ...next.effects] };
}

function handleMiscStateEvent(state: RoomState, event: EngineEvent): ReduceOutput | null {
  switch (event.type) {
    case 'update_bot_vision_check': {
      const bots = state.settings.bots.map((b) =>
        b.id === event.botId ? { ...b, lastVisionCheck: event.check } : b,
      );
      const settings = { ...state.settings, bots };
      return { state: { ...state, settings }, effects: [{ type: 'save_settings', settings }] };
    }
    case 'confirm_quota_reset':
      if (!state.players[event.playerId]?.isHost) return { state, effects: [], ack: 'forbidden' };
      return {
        // needsResetConfirm stays set until the reset is persisted and quota_updated arrives.
        state,
        effects: [{ type: 'confirm_quota_reset' }],
        ack: 'ok',
      };
    case 'quota_updated':
      return {
        state: { ...state, quotaSummary: event.quotaSummary, quotaWarning: event.quotaWarning },
        effects: [],
      };
    case 'tunnel_updated':
      return {
        state: {
          ...state,
          tunnel: {
            ...event.tunnel,
            changedSinceStart:
              state.phase !== 'LOBBY' &&
              event.tunnel.status === 'ready' &&
              event.tunnel.inviteUrl !== null &&
              event.tunnel.changedSinceStart,
          },
        },
        effects: [],
      };
    case 'bot_wins_reset_result': {
      if (!event.ok)
        return {
          state: { ...state, winsWarning: 'Не удалось сохранить сброс побед ИИ.' },
          effects: [],
        };
      const bots = state.settings.bots.map((b) =>
        b.id === event.botId ? { ...b, winResetAt: event.at } : b,
      );
      return { state: { ...state, settings: { ...state.settings, bots } }, effects: [] };
    }
    case 'match_write_result':
      if (
        event.ok ||
        (state.phase === 'FINAL' ? state.gen : state.previousFinal?.gen) !== event.finalGen
      ) {
        return { state, effects: [] };
      }
      return {
        state: { ...state, matchWriteError: event.error },
        effects: [],
      };
    case 'client_error': {
      const p = state.players[event.playerId];
      if (!p) return { state, effects: [] };
      const msg = event.code === 'OK' ? undefined : `${event.code}: ${event.message}`;
      return {
        state: {
          ...state,
          players: { ...state.players, [event.playerId]: { ...p, mapsError: msg } },
        },
        effects: [],
      };
    }
    default:
      return null;
  }
}

function reduceRoundPrepAndTimeout(
  state: RoomState,
  event: EngineEvent,
  now: number,
): ReduceOutput | null {
  switch (event.type) {
    case 'round_prepared':
      return handleRoundPrepared(state, event, now);
    case 'round_prep_failed':
      if (
        event.matchId !== state.matchId ||
        event.gen !== state.gen ||
        state.phase !== 'ROUND_LOADING' ||
        !state.loadingOrActive
      ) {
        return { state, effects: [] };
      }
      return {
        state: { ...state, loadingOrActive: { ...state.loadingOrActive, prepError: event.reason } },
        effects: [],
      };
    case 'retry_round': {
      if (!state.players[event.playerId]?.isHost) return { state, effects: [], ack: 'forbidden' };
      if (
        state.phase !== 'ROUND_LOADING' ||
        event.gen !== state.gen ||
        !state.loadingOrActive?.prepError
      ) {
        return { state, effects: [], ack: 'invalid' };
      }
      const next = createLoadingStateForRound(state, state.roundNumber, now, true);
      return { state: next.nextState, effects: next.effects, ack: 'ok' };
    }
    case 'pano_loaded':
      return handlePanoLoadedInRound(state, event.playerId, event.roundNumber, now);
    case 'pano_load_timeout':
      if (event.matchId !== state.matchId || event.gen !== state.gen) return { state, effects: [] };
      return maybeStartCountdown(state, now, true);
    case 'countdown_done':
      return handleCountdownDone(state, event, now);
    default:
      return null;
  }
}

export function reduce(state: RoomState, event: EngineEvent, now = Date.now()): ReduceOutput {
  const misc = handleMiscStateEvent(state, event) ?? reduceRoundPrepAndTimeout(state, event, now);
  if (misc) return misc;

  switch (event.type) {
    case 'update_profile':
    case 'reset_bot_wins':
      return handleProfileAction(state, event, now);
    case 'player_join':
      return wakeOnArrival(handlePlayerJoinOrReclaim(state, { kind: 'join', ...event }), now);
    case 'player_reconnect':
      return wakeOnArrival(handlePlayerJoinOrReclaim(state, { kind: 'reconnect', ...event }), now);
    case 'player_reclaim_nick':
      return wakeOnArrival(handlePlayerJoinOrReclaim(state, { kind: 'reclaim', ...event }), now);
    case 'player_viewport': {
      const p = state.players[event.playerId];
      const { viewport } = event;
      if (
        !p?.connected ||
        (p.viewport?.width === viewport.width && p.viewport.height === viewport.height)
      )
        return { state, effects: [] };
      return {
        state: { ...state, players: { ...state.players, [p.id]: { ...p, viewport } } },
        effects: [],
      };
    }
    case 'player_disconnect':
      return handlePlayerDisconnect(state, event, now);
    case 'expire_disconnected_guest':
      return handleGuestSeatExpiry(state, event.playerId, now);
    case 'release_guest_seat':
      return handleReleaseGuestSeat(state, event.playerId, event.targetPlayerId);
    case 'update_lobby':
      return handleUpdateLobby(state, event.playerId, event.patch);
    case 'add_bot':
      return handleAddBot(state, event.playerId);
    case 'copy_bot':
      return handleCopyBot(state, event.playerId, event.botId);
    case 'remove_bot':
      return handleRemoveBot(state, event.playerId, event.botId);
    case 'update_bot':
      return handleUpdateBot(state, event.playerId, event.botId, event.patch);
    case 'apply_bot_preset':
      return handleApplyBotPreset(state, event.playerId, event.botId, event.preset);
    case 'lobby_ready':
      return handleLobbyReady(state, event);
    case 'start_match':
      return handleStartMatch(state, event, now);
    case 'set_pin':
    case 'submit_guess':
      return handleActivePinOrGuess(state, event, now);
    case 'bot_turns_updated':
    case 'bot_thumb_added':
    case 'bot_guess_recorded':
    case 'bot_finding':
    case 'bot_step_patched':
    case 'bot_isolation_unconfirmed':
    case 'bot_finished':
      return handleBotEvent(state, event, now);
    case 'bot_accounting':
      return handleBotAccounting(state, event);
    case 'deadline_tick':
      return handleDeadlineTick(state, event, now);
    case 'next_round':
    case 'ready_next':
      return handleNextRound(state, event, now);
    case 'end_match':
      return handleEndMatch(state, event.playerId, now);
    case 'play_again':
      return handlePlayAgain(state, event, now);
    default:
      return { state, effects: [] };
  }
}
