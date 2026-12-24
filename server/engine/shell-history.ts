import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { refreshDejavuCount } from './dejavu-match.ts';
import { reduce } from './reduce.ts';
import { refreshBeforeEvent, refreshAfterEvent } from './shell-quota.ts';
import type { ShellDeps } from './shell.ts';
import type { EngineEvent, RoomState } from './types.ts';

export function applyShellEvent(
  prevState: RoomState,
  event: EngineEvent,
  deps: ShellDeps,
  now: number,
  { records, winRecords }: { records: MatchRecord[]; winRecords: MatchRecord[] },
) {
  const state = refreshBeforeEvent(prevState, event, deps.recalculateQuotaSummary);
  const out = reduce(state, event, now, deps.recalculateQuotaSummary, records);
  const updated = refreshAfterEvent(prevState, out.state, event, deps.recalculateQuotaSummary);
  const historyChanged = updateMatchHistory(event, records, winRecords);
  const nextState = refreshDejavuCount(
    updated,
    records,
    now,
    historyChanged ? undefined : prevState,
  );
  return { prevState, nextState, out, historyChanged };
}

function updateMatchHistory(
  event: EngineEvent,
  records: MatchRecord[],
  winRecords: MatchRecord[],
): boolean {
  if (event.type === 'bot_wins_reset_result') return event.ok;
  if (event.type !== 'match_write_result' || !event.ok) return false;
  records.push(event.record);
  winRecords.push(event.record);
  return true;
}
