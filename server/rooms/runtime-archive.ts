import type { MatchRecord } from '../../shared/storage-schemas.ts';
import type { RoomShell } from '../engine/shell.ts';
import { appendMatchRecord } from '../storage/matches.ts';

// Each shell keeps its own six-hour wins clock. Deliver durable records to all live clocks,
// including shells created while a different room's append was in flight.
const subscribers = new Map<string, Set<RoomShell>>();

export async function flushRoomArchives(file: string) {
  await Promise.all(Array.from(subscribers.get(file) ?? [], (s) => s.flushMatchWrites()));
}

export function roomArchive(file: string) {
  const shells = subscribers.get(file) ?? new Set<RoomShell>();
  let source: RoomShell | undefined;
  return {
    attach(shell: RoomShell) {
      source = shell;
      shells.add(shell);
      subscribers.set(file, shells);
    },
    detach() {
      if (source) shells.delete(source);
      if (!shells.size && subscribers.get(file) === shells) subscribers.delete(file);
    },
    async append(record: MatchRecord) {
      await appendMatchRecord(file, record);
      for (const peer of shells) {
        if (
          peer === source ||
          peer
            .getMatchRecords()
            .some((r) => r.matchId === record.matchId && r.startedAt === record.startedAt)
        )
          continue;
        peer.dispatch({ type: 'match_write_result', ok: true, record });
      }
    },
    flush: () => flushRoomArchives(file),
  };
}
