import { planNmpzTiles, type LevelPanorama } from '../../shared/nmpz-tiles.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import type { PrepareRoundRequest, RoomState, RoundTarget } from '../engine/types.ts';
import type { LocationService } from '../location.ts';

/**
 * Finds the place of a round and, for a round with bots, fetches their start frames. The search
 * can take seconds. A match that was stopped or restarted meanwhile no longer needs the frames,
 * and each of them costs quota, so the room is asked again before they are requested.
 */
export function createPrepareRound(deps: {
  locationService: LocationService;
  syntheticPanorama?: LevelPanorama;
  prepareStartViews: (target: RoundTarget) => Promise<void>;
  prepareNmpzFrame?: (
    target: RoundTarget,
    size: FrameSize,
    stillWanted: () => boolean,
    manualRetry?: boolean,
  ) => Promise<RoundTarget['nmpzFrame']>;
  /** The room as it is now; undefined before the shell exists. */
  getState: () => RoomState | undefined;
}): (request: PrepareRoundRequest) => Promise<RoundTarget> {
  return async ({
    matchId,
    gen,
    map,
    region,
    excludeCountryIds,
    withBots,
    nmpzSize,
    nmpzDisplaySize,
    manualRetry,
  }) => {
    const target = await deps.locationService.prepareRoundLocation({
      map,
      region,
      excludeCountryIds,
    });
    const stillWanted = () => {
      const state = deps.getState();
      return (
        !state ||
        (state.matchId === matchId && state.gen === gen && state.phase === 'ROUND_LOADING')
      );
    };
    // The engine drops the result of a round it no longer waits for, with or without frames.
    if (!stillWanted()) return target;
    if (nmpzSize) {
      const nmpzFrame = await deps.prepareNmpzFrame?.(target, nmpzSize, stillWanted, manualRetry);
      if (!stillWanted()) return target;
      if (!nmpzFrame) throw new Error('Не удалось подготовить кадр NMPZ');
      const displaySize = nmpzDisplaySize ?? nmpzSize;
      const tilePlan =
        deps.syntheticPanorama &&
        planNmpzTiles(displaySize, nmpzFrame.heading, deps.syntheticPanorama);
      return { ...target, nmpzFrame: { ...nmpzFrame, displaySize, ...(tilePlan && { tilePlan }) } };
    } else if (withBots) await deps.prepareStartViews(target);
    return target;
  };
}
