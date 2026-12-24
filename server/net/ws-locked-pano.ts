import { isDynamicGoal } from '../../shared/match-goals.ts';
import { requiresLockedViewer } from '../engine/dejavu-match.ts';
import type { AckResult, ClientMessage } from '../../shared/protocol.ts';
import type { RoomState } from '../engine/types.ts';
import { reserveLockedLoad } from '../rooms/runtime-quota.ts';
import type { CoordCtx } from './ws.ts';

type Context = Pick<CoordCtx, 'shell' | 'quotaManager' | 'fakeMode'>;
type Request = Extract<ClientMessage, { type: 'reserve_locked_pano' }>;

export function lockedReplay(state: RoomState): boolean {
  const target = state.loadingOrActive?.target;
  const opening = target?.opening;
  return (
    state.settings.map === 'dejavu' &&
    !!target?.nmpzFrame &&
    !!opening &&
    requiresLockedViewer(opening)
  );
}

interface Seat {
  panoId: string;
  mounts: Set<string>;
  covered: number;
}

// Only a server-confirmed replacement changes the panorama within a round.
// Retrying the same view changes gen, never its constructor or remount limit.
export class LockedMounts {
  private round?: string;
  private readonly seats = new Map<string, Seat>();

  reserve(ctx: Context, playerId: string, msg: Request): AckResult {
    const state = ctx.shell.getState();
    const active = state.loadingOrActive;
    const player = state.players[playerId];
    if (
      msg.viewerId !== playerId ||
      !player?.connected ||
      player.leftRoom ||
      player.isSpectator ||
      !active?.humanGuesses[playerId]
    )
      return 'forbidden';
    if (
      (state.phase !== 'ROUND_LOADING' && state.phase !== 'ROUND_ACTIVE') ||
      msg.matchId !== state.matchId ||
      msg.gen !== state.gen ||
      msg.roundNumber !== state.roundNumber ||
      (active.blinkEndsAt !== undefined && Date.now() >= active.blinkEndsAt)
    )
      return 'round_over';
    if (!active.target || !lockedReplay(state) || active.prepError) return 'invalid';
    if (ctx.fakeMode) return 'ok';

    const round = `${state.matchId}:${state.matchStartedAt ?? 'unstarted'}:${state.roundNumber}`;
    if (round !== this.round) {
      this.round = round;
      this.seats.clear();
    }
    const { panoId } = active.target;
    const last = this.seats.get(playerId);
    const seat: Seat =
      last?.panoId === panoId ? last : { panoId, mounts: new Set(), covered: last?.covered ?? 0 };
    const key = `${msg.gen}:${msg.mountId}`;
    if (seat.mounts.has(key)) return 'ok';
    const extra = seat.covered >= 2 ? { keepForMatch: this.unspent(state) } : undefined;
    if (seat.mounts.size >= 2 || !reserveLockedLoad(ctx.quotaManager, extra)) {
      if (state.phase === 'ROUND_LOADING') {
        const { matchId, gen, roundNumber } = state;
        ctx.shell.dispatch({
          type: 'round_prep_failed',
          matchId,
          gen,
          roundNumber,
          reason:
            seat.mounts.size >= 2
              ? 'Исчерпан лимит загрузок этой панорамы.'
              : 'Не удалось зарезервировать квоту Google API для панорамы.',
        });
      }
      return 'invalid';
    }
    if (!extra) seat.covered++;
    seat.mounts.add(key);
    this.seats.set(playerId, seat);
    return 'ok';
  }

  // Standalone rooms have no lease. Protect the other seats and future fixed rounds.
  private unspent(state: RoomState): number {
    const seats = Object.keys(state.dejavu?.profiles ?? state.players).length;
    const rounds = isDynamicGoal(state.settings)
      ? 1
      : state.settings.rounds - state.roundNumber + 1;
    let remaining = 2 * seats * rounds;
    for (const seat of this.seats.values()) remaining -= seat.covered;
    return Math.max(0, remaining);
  }
}
