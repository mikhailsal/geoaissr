import type { QuotaSummaryView } from '../../shared/protocol.ts';
import type { SettingsFile } from '../../shared/storage-schemas.ts';
import { roundCamera } from '../engine/camera.ts';
import type { RoomState } from '../engine/types.ts';
import { matchInProgress } from '../rooms/activity.ts';
import { futureFrameRequests } from '../rooms/runtime-quota.ts';
import type { AppPaths } from '../paths.ts';
import { createQuotaManager, type QuotaManager } from '../storage/quota.ts';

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

// Standalone play has no shared room leases. Keep the monthly surplus available for retries,
// but leave both attempts of every later NMPZ round untouched. Reset still belongs to the host.
export function createStandaloneImageQuota(base: QuotaManager) {
  let futureStills = 0;
  let nmpz = false;
  const manager: QuotaManager = {
    ...base,
    tryReservePanorama(count) {
      return !nmpz && manager.tryReserveStatic(count);
    },
    tryReserveStatic(count, replay) {
      if (
        futureStills &&
        base.getState().staticRequests + count + futureStills > base.getCeilings().staticRequests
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
      futureStills = running ? futureFrameRequests(state) : 0;
    },
  };
}
