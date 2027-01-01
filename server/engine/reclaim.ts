import type { PlayerState, ReduceOutput, RoomState } from './types.ts';

/** A reclaimed seat may receive a new ID, but is still one participant across all rounds. */
function remapSeat(state: RoomState, oldId: string, newId: string): RoomState {
  if (oldId === newId) return state;
  const id = (value: string) => (value === oldId ? newId : value);
  function rekey<T>(items: Record<string, T>): Record<string, T> {
    return Object.fromEntries(Object.entries(items).map(([key, item]) => [id(key), item]));
  }
  const active = state.loadingOrActive;
  const results = state.results;
  const playedRounds = state.playedRounds.map((round) => {
    const entry = round.entriesByParticipant[oldId];
    if (!entry) return round;
    return {
      ...round,
      entriesByParticipant: {
        ...rekey(round.entriesByParticipant),
        [newId]: { ...entry, id: newId },
      },
      ...(round.privateOpening && {
        privateOpening: {
          ...round.privateOpening,
          attempts: round.privateOpening.attempts.map((a) => ({ ...a, id: id(a.id) })),
        },
      }),
      ...(round.privateUnexposed && {
        privateUnexposed: {
          ...round.privateUnexposed,
          attempts: round.privateUnexposed.attempts.map((a) => ({ ...a, id: id(a.id) })),
        },
      }),
      humanGuessTrails: round.humanGuessTrails && rekey(round.humanGuessTrails),
      humanPinFeedback: round.humanPinFeedback && rekey(round.humanPinFeedback),
    };
  });
  return {
    ...state,
    ...(state.ghostPlan && {
      ghostPlan: { ...state.ghostPlan, profiles: rekey(state.ghostPlan.profiles) },
    }),
    ...(state.dejavu && { dejavu: { ...state.dejavu, profiles: rekey(state.dejavu.profiles) } }),
    playerOrder: state.playerOrder.map(id),
    lobbyReadyIds: state.lobbyReadyIds?.map(id),
    lobbyCancelledIds: state.lobbyCancelledIds?.map(id),
    loadingOrActive: active && { ...active, humanGuesses: rekey(active.humanGuesses) },
    playedRounds,
    results: results && {
      ...results,
      entries: results.entries.map((entry) =>
        entry.id === oldId ? { ...entry, id: newId } : entry,
      ),
      readyIds: results.readyIds.map(id),
      completion: { ...results.completion, confirmedIds: results.completion.confirmedIds.map(id) },
    },
    damageIds: state.damageIds?.map(id),
    damageForfeits: state.damageForfeits && rekey(state.damageForfeits),
  };
}

export function reclaimExistingPlayer(
  state: RoomState,
  opts: {
    playerId: string;
    oldPlayerId: string;
    newSecret: string;
    isHost?: boolean;
    profileId?: string;
  },
): ReduceOutput {
  const old = state.players[opts.oldPlayerId];
  if (!old || (opts.oldPlayerId !== opts.playerId && state.players[opts.playerId]))
    return { state, effects: [] };
  if (old.profileId && old.profileId !== opts.profileId) return { state, effects: [] };
  if (old.isHost && opts.isHost === false) return { state, effects: [] };
  const restPlayers = Object.fromEntries(
    Object.entries(state.players).filter(([id]) => id !== opts.oldPlayerId),
  );
  const migrated: PlayerState = {
    ...old,
    profileId: opts.profileId ?? old.profileId,
    id: opts.playerId,
    secret: opts.newSecret,
    connected: true,
    disconnectedAt: undefined,
    leftRoom: undefined,
    isHost: old.isHost || Boolean(opts.isHost),
  };
  return {
    state: {
      ...remapSeat(state, opts.oldPlayerId, opts.playerId),
      players: { ...restPlayers, [opts.playerId]: migrated },
    },
    effects: [],
  };
}
