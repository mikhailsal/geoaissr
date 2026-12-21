import type { QuotaSummaryView } from '../../shared/protocol.ts';
import type { SettingsFile } from '../../shared/storage-schemas.ts';
import { roundCamera } from '../engine/camera.ts';
import type { RoomState } from '../engine/types.ts';
import { matchInProgress } from '../rooms/activity.ts';
import { futureFrameRequests } from '../rooms/runtime-quota.ts';
import type { AppPaths } from '../paths.ts';
import {
  calculateWorstCaseMatchCost,
  createQuotaManager,
  type QuotaManager,
} from '../storage/quota.ts';

export function createConfiguredQuotaManager(paths: AppPaths, settings: SettingsFile) {
  return createQuotaManager(paths.quotaFile, Date.now, {
    ceilings: settings.quotaCeilings,
    apiUsageFile: paths.apiUsageFile,
  });
}

export function formatQuotaUsageLine(quota: QuotaSummaryView): string {
  return [
    `Static ${quota.staticUsed}/${quota.staticCeiling} (${quota.metrics.static.percent}%)`,
    `Pano ${quota.panoUsed}/${quota.panoCeiling} (${quota.metrics.pano.percent}%)`,
    `Карты ${quota.mapUsed}/${quota.mapCeiling} (${quota.metrics.map.percent}%)`,
  ].join(', ');
}

function futureStaticRequests(state: RoomState): number {
  // Single-mode games have no schedule and retain their original frame-only protection.
  if (!state.cameraSchedule) return futureFrameRequests(state);
  const future = state.cameraSchedule.slice(Math.max(0, state.roundNumber));
  return calculateWorstCaseMatchCost({
    rounds: future.length,
    humanCount: state.playerOrder.length,
    botMoveLimits: state.settings.bots.filter((bot) => bot.enabled).map((bot) => bot.moveLimit),
    nmpzRounds: future.filter((mode) => mode === 'nmpz').length,
    tileViewer: true,
  }).staticRequests;
}

// Retry generations share the same round number. Only moving into the next round releases
// its scheduled budget; the current round can use any remaining monthly surplus.
export function createStandaloneImageQuota(base: QuotaManager) {
  let reserved = 0;
  let nmpz = false;
  const manager: QuotaManager = {
    ...base,
    tryReservePanorama(count) {
      return !nmpz && manager.tryReserveStatic(count);
    },
    tryReserveStaticRetry(count) {
      return nmpz && manager.tryReserveStatic(count);
    },
    tryReserveStatic(count, replay) {
      if (count < 0) return false;
      if (
        reserved &&
        base.getState().staticRequests + count + reserved > base.getCeilings().staticRequests
      )
        return false;
      return base.tryReserveStatic(count, replay);
    },
  };
  return {
    manager,
    observe(state: RoomState) {
      const running = matchInProgress(state.phase);
      nmpz = running && !!roundCamera(state).nmpz;
      reserved = running ? futureStaticRequests(state) : 0;
    },
  };
}
