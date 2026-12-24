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

// The preflight covers an initial constructor and one remount per human. A retry
// generation invalidates old requests but must not replenish this round's budget.
export class LockedMounts {
  private round?: string;
  private readonly seats = new Map<string, Set<string>>();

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
    if (!lockedReplay(state)) return 'invalid';
    if (ctx.fakeMode) return 'ok';

    const round = `${state.matchId}:${state.matchStartedAt ?? 'unstarted'}:${state.roundNumber}`;
    if (round !== this.round) {
      this.round = round;
      this.seats.clear();
    }
    const mounts = this.seats.get(playerId) ?? new Set<string>();
    const key = `${msg.gen}:${msg.mountId}`;
    if (mounts.has(key)) return 'ok';
    if (mounts.size >= 2 || !reserveLockedLoad(ctx.quotaManager)) return 'invalid';
    mounts.add(key);
    this.seats.set(playerId, mounts);
    return 'ok';
  }
}
