import { MAX_BOTS, MAX_HUMANS } from '../../shared/protocol.ts';
import type { RoomState } from '../engine/types.ts';
import {
  calculateWorstCaseMatchCost,
  type QuotaManager,
  type WorstCaseCost,
} from '../storage/quota.ts';

interface Lease extends WorstCaseCost {
  bots: number;
  vision: number;
  notify: () => void;
}
const pools = new WeakMap<QuotaManager, Set<Lease>>();
const empty = () => ({ staticRequests: 0, panoLoads: 0, mapLoads: 0, bots: 0 });
function held(pool: Set<Lease>, except: Lease) {
  const total = empty();
  for (const other of pool) {
    total.bots += other.vision;
    if (other === except) continue;
    total.staticRequests += other.staticRequests;
    total.panoLoads += other.panoLoads;
    total.mapLoads += other.mapLoads;
    total.bots += other.bots;
  }
  return total;
}

// The engine verifies start and publishes its new phase in one synchronous dispatch. Reserve
// for all seats, including mid-match arrivals. Debit the shared ledger only for actual usage.
export function createRoomQuota(base: QuotaManager, notify: () => void) {
  const pool = pools.get(base) ?? new Set<Lease>();
  pools.set(base, pool);
  const own: Lease = { ...empty(), vision: 0, notify };
  pool.add(own);
  let active = false;
  const changed = () => {
    for (const peer of pool) queueMicrotask(peer.notify);
  };
  const manager: QuotaManager = {
    ...base,
    confirmReset: () => {
      throw new Error('Сброс общей квоты доступен только оператору установки');
    },
    canStartMatch(opts) {
      const check = base.canStartMatch({ ...opts, humanCount: MAX_HUMANS });
      const used = base.getState(),
        cap = base.getCeilings(),
        reserved = held(pool, own);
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
    },
    tryReserveStatic(count, replay) {
      if (!pool.has(own) || (!replay && (!active || count > own.staticRequests))) return false;
      const keep = held(pool, own).staticRequests;
      if (base.getState().staticRequests + count + keep > base.getCeilings().staticRequests)
        return false;
      const ok = base.tryReserveStatic(
        count,
        replay && { keepForMatch: keep + Math.max(own.staticRequests, replay.keepForMatch) },
      );
      if (ok && !replay) own.staticRequests -= count;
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
  return {
    manager,
    observe(state: RoomState) {
      const running = state.phase !== 'LOBBY' && state.phase !== 'FINAL';
      if (running === active) return;
      active = running;
      const bots = state.settings.bots.filter((b) => b.enabled);
      Object.assign(
        own,
        running
          ? {
              ...calculateWorstCaseMatchCost({
                rounds: state.settings.rounds,
                humanCount: MAX_HUMANS,
                botMoveLimits: bots.map((b) => b.moveLimit),
              }),
              bots: bots.length,
            }
          : empty(),
      );
      changed();
    },
    async vision<T>(work: () => Promise<T>, denied: T) {
      if (!pool.has(own) || held(pool, own).bots + own.bots >= MAX_BOTS) return denied;
      own.vision++;
      changed();
      try {
        return await work();
      } finally {
        own.vision--;
        changed();
      }
    },
    dispose() {
      pool.delete(own);
      changed();
    },
  };
}
