import { skipsStaticFrames } from '../engine/dejavu-match.ts';
import { nmpzRounds, roundCamera } from '../engine/camera.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { MAX_BOTS } from '../../shared/protocol.ts';
import type { RoomState } from '../engine/types.ts';
import { matchHumanCapacity, matchInProgress } from './activity.ts';
import {
  calculateWorstCaseMatchCost,
  STATIC_FRAME_ATTEMPTS,
  type QuotaManager,
  type WorstCaseCost,
} from '../storage/quota.ts';

interface Lease extends WorstCaseCost {
  bots: number;
  extraSlots: number;
  nmpzRound?: { number: number; remaining: number };
  dynamicRound?: number;
  futureStatic: number;
  notify: () => void;
}
const pools = new WeakMap<QuotaManager, Set<Lease>>();
export function refreshRoomQuotas(base: QuotaManager): void {
  for (const lease of pools.get(base) ?? []) lease.notify();
}

const empty = () => ({ staticRequests: 0, panoLoads: 0, mapLoads: 0, bots: 0 });
function held(pool: Set<Lease>, except: Lease) {
  const total = empty();
  for (const other of pool) {
    total.bots += other.extraSlots;
    if (other === except) continue;
    total.staticRequests += other.staticRequests;
    total.panoLoads += other.panoLoads;
    total.mapLoads += other.mapLoads;
    total.bots += other.bots;
  }
  return total;
}

function preflight(
  base: QuotaManager,
  reserved: ReturnType<typeof held>,
  opts: Parameters<QuotaManager['canStartMatch']>[0],
) {
  const check = base.canStartMatch(opts);
  const used = base.getState(),
    cap = base.getCeilings();
  for (const k of ['staticRequests', 'panoLoads', 'mapLoads'] as const) {
    if (reserved[k] && used[k] + reserved[k] + check.worstCase[k] > cap[k]) {
      check.reasons.push('Часть квоты занята другой комнатой. Дождитесь окончания партии.');
      break;
    }
  }
  if (reserved.bots + opts.botMoveLimits.length > MAX_BOTS)
    check.reasons.push(
      'Лимит ИИ занят. Уменьшите число ботов или дождитесь завершения другой партии или проверки зрения.',
    );
  return { ...check, allowed: !check.reasons.length };
}

/** Dynamic games buy one round at a time. Results quote the next camera, not the last. */
export function quotaOptions(state: RoomState) {
  const dynamic = isDynamicGoal(state.settings);
  const round =
    state.phase === 'ROUND_RESULTS' ? state.roundNumber + 1 : Math.max(1, state.roundNumber);
  const botMoveLimits = state.settings.bots
    .filter((bot) => bot.enabled)
    .map((bot) => bot.moveLimit);
  return {
    rounds: dynamic ? 1 : state.settings.rounds,
    humanCount: state.playerOrder.length,
    ghostCount: state.ghosts?.length ?? 0,
    botMoveLimits,
    // Before the draw any fixed replay might require a locked SDK panorama. Reserve
    // those loads both in the lobby estimate and in the concurrent-room lease.
    tileViewer: state.settings.map !== 'dejavu',
    nmpzRounds: skipsStaticFrames(state)
      ? 0
      : dynamic
        ? Number(!!roundCamera(state, round).nmpz)
        : nmpzRounds(state),
  };
}

function pooledHumanCapacity(opts: Parameters<QuotaManager['canStartMatch']>[0]) {
  return matchHumanCapacity(opts.botMoveLimits.length + (opts.ghostCount ?? 0));
}

function budget(state: RoomState, rounds?: number) {
  const options = quotaOptions(state);
  const bots = options.botMoveLimits.length;
  return {
    ...calculateWorstCaseMatchCost({
      ...options,
      rounds: rounds ?? options.rounds,
      humanCount: pooledHumanCapacity(options),
    }),
    bots,
  };
}

/** Reserve the scheduled rounds after this one, regardless of its retry generation. */
export function futureStaticRequests(state: RoomState): number {
  if (isDynamicGoal(state.settings) || skipsStaticFrames(state)) return 0;
  const played = Math.max(0, state.roundNumber);
  // Single-mode games keep their original frame-only protection.
  if (!state.cameraSchedule) return Math.max(0, nmpzRounds(state) - played) * STATIC_FRAME_ATTEMPTS;
  const future = state.cameraSchedule.slice(played);
  return budget({ ...state, cameraSchedule: future }, future.length).staticRequests;
}

// Ordinary loads are after-the-fact receipts. Locked replays can fail closed
// before buying a panorama, including when another room holds the remaining quota.
type MountManager = QuotaManager & {
  allowsLockedMount?: () => boolean;
  chargeExtraMount?: () => boolean;
};

export function reserveLockedLoad(
  manager: MountManager,
  extra?: { keepForMatch: number },
): boolean {
  if (manager.needsResetConfirm() || manager.hasWriteError()) return false;
  if (manager.getState().panoLoads + (extra?.keepForMatch ?? 0) >= manager.getCeilings().panoLoads)
    return false;
  if (extra && manager.chargeExtraMount) {
    if (!manager.chargeExtraMount()) return false;
  } else {
    if (manager.allowsLockedMount?.() === false) return false;
    manager.recordPanoLoad();
  }
  return !manager.hasWriteError() && !manager.needsResetConfirm();
}

function lockedCharges(base: QuotaManager, pool: Set<Lease>, own: Lease, active: () => boolean) {
  return {
    allowsLockedMount: () =>
      active() &&
      pool.has(own) &&
      own.panoLoads > 0 &&
      base.getState().panoLoads + held(pool, own).panoLoads < base.getCeilings().panoLoads,
    // A replacement beyond the preflight must leave this room's lease intact too.
    chargeExtraMount() {
      if (!active() || !pool.has(own)) return false;
      const reserved = own.panoLoads + held(pool, own).panoLoads;
      if (base.getState().panoLoads + reserved >= base.getCeilings().panoLoads) return false;
      base.recordPanoLoad();
      queueMicrotask(() => {
        refreshRoomQuotas(base);
      });
      return true;
    },
  };
}

function roomManager(
  base: QuotaManager,
  pool: Set<Lease>,
  own: Lease,
  active: () => boolean,
): QuotaManager {
  const manager: MountManager = {
    ...lockedCharges(base, pool, own, active),
    ...base,
    confirmReset: () => {
      throw new Error('Сброс общей квоты доступен только оператору установки');
    },
    canStartMatch: (opts) =>
      preflight(base, held(pool, own), {
        ...opts,
        humanCount: pooledHumanCapacity(opts),
      }),
    tryReservePanorama(count) {
      return !own.nmpzRound && manager.tryReserveStatic(count);
    },
    tryReserveStatic(count, replay) {
      if (count < 0) return false;
      if (!pool.has(own) || (!replay && (!active() || count > own.staticRequests))) return false;
      const available = own.nmpzRound?.remaining ?? own.staticRequests - own.futureStatic;
      if (!replay && count > available) return false;
      const keep = held(pool, own).staticRequests;
      if (base.getState().staticRequests + count + keep > base.getCeilings().staticRequests)
        return false;
      const ok = base.tryReserveStatic(
        count,
        replay && { keepForMatch: keep + Math.max(own.staticRequests, replay.keepForMatch) },
      );
      if (ok && !replay) {
        own.staticRequests -= count;
        if (own.nmpzRound) own.nmpzRound.remaining -= count;
      }
      if (ok && replay)
        queueMicrotask(() => {
          refreshRoomQuotas(base);
        });
      return ok;
    },
    tryReserveStaticRetry(count) {
      const round = own.nmpzRound;
      if (!active() || !pool.has(own) || !round) return false;
      const fromRound = Math.min(count, round.remaining);
      if (fromRound === count) return manager.tryReserveStatic(count);
      const reserved = own.staticRequests + held(pool, own).staticRequests;
      if (
        base.getState().staticRequests + reserved + count - fromRound >
        base.getCeilings().staticRequests
      )
        return false;
      const ok = base.tryReserveStatic(count);
      if (ok) {
        own.staticRequests -= fromRound;
        round.remaining -= fromRound;
        queueMicrotask(() => {
          refreshRoomQuotas(base);
        });
      }
      return ok;
    },
    recordPanoLoad(count = 1) {
      base.recordPanoLoad(count);
      own.panoLoads = Math.max(0, own.panoLoads - count);
    },
    recordMapLoad(count = 1) {
      base.recordMapLoad(count);
      own.mapLoads = Math.max(0, own.mapLoads - count);
    },
  };
  return manager;
}

function launchManager(
  base: QuotaManager,
  pool: Set<Lease>,
  own: Lease,
  active: () => boolean,
  mode: 'pooled' | 'standalone',
): QuotaManager {
  // Standalone hosts keep their existing reset rights and image accounting. Only
  // the launch limit is shared with concurrent vision checks and stopping bots.
  return mode === 'standalone'
    ? { ...base, canStartMatch: (opts) => preflight(base, held(pool, own), opts) }
    : roomManager(base, pool, own, active);
}

function frameAllowance(state: RoomState) {
  return !skipsStaticFrames(state) && roundCamera(state).nmpz
    ? { number: state.roundNumber, remaining: STATIC_FRAME_ATTEMPTS }
    : undefined;
}

function updateFixedLease(own: Lease, state: RoomState, running: boolean, changed: () => void) {
  own.futureStatic = running ? futureStaticRequests(state) : 0;
  if (!running) {
    own.dynamicRound = undefined;
    own.nmpzRound = undefined;
  } else if (own.nmpzRound?.number !== state.roundNumber) {
    // A retry changes the generation, not the round number. Never reset its allowance.
    // The match budget already includes the new round; only the old unused hold expires.
    if (own.nmpzRound?.remaining) {
      own.staticRequests -= own.nmpzRound.remaining;
      changed();
    }
    own.nmpzRound = frameAllowance(state);
  }
}

function updateDynamicLease(own: Lease, state: RoomState): boolean {
  if (state.phase === 'ROUND_RESULTS') {
    // Maps may still load on results. Return unused imagery to the pool immediately.
    const released = own.staticRequests > 0 || own.panoLoads > 0;
    own.staticRequests = 0;
    own.panoLoads = 0;
    own.nmpzRound = undefined;
    return released;
  }
  if (own.dynamicRound === state.roundNumber) return false;
  own.dynamicRound = state.roundNumber;
  Object.assign(own, budget(state));
  own.nmpzRound = frameAllowance(state);
  return true;
}

// The engine verifies start and publishes its new phase in one synchronous dispatch. Reserve
// for all seats, including mid-match arrivals. Debit the shared ledger only for actual usage.
export function createRoomQuota(
  base: QuotaManager,
  notify: () => void,
  mode: 'pooled' | 'standalone' = 'pooled',
) {
  const pool = pools.get(base) ?? new Set<Lease>();
  pools.set(base, pool);
  const own: Lease = { ...empty(), extraSlots: 0, futureStatic: 0, notify };
  pool.add(own);
  let active = false;
  const changed = () => {
    for (const peer of pool) queueMicrotask(peer.notify);
  };
  const manager = launchManager(base, pool, own, () => active, mode);
  return {
    manager,
    observe(state: RoomState) {
      const running = matchInProgress(state.phase);
      if (mode === 'standalone') {
        if (running !== active) {
          active = running;
          own.bots = running ? state.settings.bots.filter((bot) => bot.enabled).length : 0;
        }
        return;
      }
      if (running && isDynamicGoal(state.settings)) {
        active = true;
        if (updateDynamicLease(own, state)) changed();
        return;
      }
      updateFixedLease(own, state, running, changed);
      if (running === active) return;
      active = running;
      Object.assign(own, running ? budget(state) : empty());
      changed();
    },
    drain(job: Promise<void>) {
      // A slot may own a Detective pair. Keep its budget until both children exit.
      const slots = own.bots;
      own.extraSlots += slots;
      return job.finally(() => {
        own.extraSlots -= slots;
        changed();
      });
    },
    async vision<T>(work: () => Promise<T>, denied: T) {
      if (!pool.has(own) || held(pool, own).bots + own.bots >= MAX_BOTS) return denied;
      own.extraSlots++;
      changed();
      try {
        return await work();
      } finally {
        own.extraSlots--;
        changed();
      }
    },
    dispose() {
      pool.delete(own);
      changed();
    },
  };
}
