import { isDynamicGoal } from '../../shared/match-goals.ts';
import type { EngineEvent, RoomState } from './types.ts';

type Refresh = (state: RoomState) => RoomState['quotaSummary'];

/** Recheck the shared pool at the point a new lease might be taken. */
export function refreshBeforeEvent(
  state: RoomState,
  event: EngineEvent,
  refresh?: Refresh,
): RoomState {
  if (!refresh) return state;
  const starting = event.type === 'start_match' && state.phase === 'LOBBY';
  const advancing =
    state.phase === 'ROUND_RESULTS' &&
    isDynamicGoal(state.settings) &&
    (event.type === 'next_round' ||
      (event.type === 'deadline_tick' && event.kind === 'results') ||
      event.type === 'player_join' ||
      event.type === 'player_reclaim_nick' ||
      event.type === 'player_reconnect');
  return starting || advancing ? { ...state, quotaSummary: refresh(state) } : state;
}

/** The first results view needs the next camera's cost, not the round just scored. */
export function refreshAfterEvent(
  previous: RoomState,
  state: RoomState,
  event: EngineEvent,
  refresh?: Refresh,
): RoomState {
  if (!refresh) return state;
  const lobby =
    state.phase === 'LOBBY' &&
    event.type !== 'player_viewport' &&
    event.type !== 'quota_updated' &&
    event.type !== 'confirm_quota_reset';
  const preview =
    state.phase === 'ROUND_RESULTS' &&
    previous.phase !== 'ROUND_RESULTS' &&
    isDynamicGoal(state.settings);
  return lobby || preview ? { ...state, quotaSummary: refresh(state) } : state;
}
