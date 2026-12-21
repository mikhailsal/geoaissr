import { nmpzRounds, roundCamera } from '../engine/camera.ts';
import { MAX_BOTS, MAX_HUMANS } from '../../shared/protocol.ts';
import type { RoomState } from '../engine/types.ts';
import { matchInProgress } from './activity.ts';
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
  futureStills: number;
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
  const check = base.canStartMatch({ ...opts, humanCount: MAX_HUMANS });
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
      'Лимит ИИ занят. Уменьшите число ботов или дождитесь окончания другой партии.',
    );
  return { ...check, allowed: !check.reasons.length };
}

function budget(state: RoomState, botMoveLimits: number[]) {
  return {
    ...calculateWorstCaseMatchCost({
      rounds: state.settings.rounds,
      humanCount: MAX_HUMANS,
      botMoveLimits,
      tileViewer: true,
      nmpzRounds: nmpzRounds(state),
    }),
    bots: botMoveLimits.length,
  };
}

/** A mixed match has a fixed schedule; single-mode matches can omit it. */
export function futureFrameRequests(state: RoomState): number {
  const future = state.cameraSchedule?.slice(state.roundNumber);
  const stills = future
    ? future.filter((mode) => mode === 'nmpz').length
    : Math.max(0, nmpzRounds(state) - state.roundNumber);
  return stills * STATIC_FRAME_ATTEMPTS;
}

function roomManager(
  base: QuotaManager,
  pool: Set<Lease>,
  own: Lease,
  active: () => boolean,
): QuotaManager {
  const manager: QuotaManager = {
    ...base,
    confirmReset: () => {
      throw new Error('Сброс общей квоты доступен только оператору установки');
    },
    canStartMatch: (opts) => preflight(base, held(pool, own), opts),
    tryReservePanorama(count) {
      return !own.nmpzRound && manager.tryReserveStatic(count);
    },
    tryReserveStatic(count, replay) {
      if (!pool.has(own) || (!replay && (!active() || count > own.staticRequests))) return false;
      const available = own.nmpzRound?.remaining ?? own.staticRequests - own.futureStills;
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

// The engine verifies start and publishes its new phase in one synchronous dispatch. Reserve
// for all seats, including mid-match arrivals. Debit the shared ledger only for actual usage.
export function createRoomQuota(base: QuotaManager, notify: () => void) {
  const pool = pools.get(base) ?? new Set<Lease>();
  pools.set(base, pool);
  const own: Lease = { ...empty(), extraSlots: 0, futureStills: 0, notify };
  pool.add(own);
  let active = false;
  const changed = () => {
    for (const peer of pool) queueMicrotask(peer.notify);
  };
  const manager = roomManager(base, pool, own, () => active);
  return {
    manager,
    observe(state: RoomState) {
      const running = matchInProgress(state.phase);
      // Ordinary panorama retries cannot borrow a future shared frame's reservation.
      own.futureStills = running ? futureFrameRequests(state) : 0;
      if (!running) own.nmpzRound = undefined;
      else if (own.nmpzRound?.number !== state.roundNumber) {
        // A retry changes the generation, not the round number. Never reset its allowance.
        // The match budget already includes the new round; only the old unused hold expires.
        if (own.nmpzRound?.remaining) {
          own.staticRequests -= own.nmpzRound.remaining;
          changed();
        }
        own.nmpzRound = roundCamera(state).nmpz
          ? { number: state.roundNumber, remaining: STATIC_FRAME_ATTEMPTS }
          : undefined;
      }
      if (running === active) return;
      active = running;
      const bots = state.settings.bots.filter((b) => b.enabled);
      Object.assign(
        own,
        running
          ? budget(
              state,
              bots.map((b) => b.moveLimit),
            )
          : empty(),
      );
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
