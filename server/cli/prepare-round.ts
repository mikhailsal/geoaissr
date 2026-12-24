import { planNmpzTiles, type LevelPanorama } from '../../shared/nmpz-tiles.ts';
import type { createStreetViewTiles } from '../images/street-view-tiles.ts';
import { NMPZ_FOV, NMPZ_PITCH, type FrameSize } from '../../shared/nmpz.ts';
import type { PrepareRoundRequest, RoomState, RoundTarget } from '../engine/types.ts';
import type { LocationService } from '../location.ts';

interface PreparationDeps {
  locationService: LocationService;
  syntheticPanorama?: LevelPanorama;
  tileService?: ReturnType<typeof createStreetViewTiles>;
  prepareStartViews: (target: RoundTarget, stillWanted: () => boolean) => Promise<void>;
  prepareNmpzFrame?: (
    target: RoundTarget,
    size: FrameSize,
    stillWanted: () => boolean,
    manualRetry?: boolean,
  ) => Promise<RoundTarget['nmpzFrame']>;
  /** The room as it is now; undefined before the shell exists. */
  getState: () => RoomState | undefined;
}

/**
 * Finds the place of a round and, for a round with bots, fetches their start frames. The search
 * can take seconds. A match that was stopped or restarted meanwhile no longer needs the frames,
 * and each of them costs quota, so the room is asked again before they are requested.
 */
export function createPrepareRound(
  deps: PreparationDeps,
): (request: PrepareRoundRequest) => Promise<RoundTarget> {
  return async ({
    matchId,
    gen,
    map,
    region,
    excludeCountryIds,
    withBots,
    nmpzSize,
    nmpzDisplaySize,
    nmpzViewers,
    manualRetry,
    revisit,
  }) => {
    const target = await deps.locationService.prepareRoundLocation({
      map,
      region,
      excludeCountryIds,
      ...(revisit && { revisit }),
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
      // Tiles only represent a level 90° view. Leave tiles undefined (SDK load) for
      // locked replays. The JPEG stays available to bots, never as a wide-view fallback.
      const opening = target.opening;
      if (opening && (opening.horizontalFov !== NMPZ_FOV || opening.pitch !== NMPZ_PITCH)) {
        return { ...target, nmpzFrame: { ...nmpzFrame, displaySize } };
      }
      const tilePlan =
        deps.syntheticPanorama &&
        planNmpzTiles(displaySize, nmpzFrame.heading, deps.syntheticPanorama);
      const tiles = await deps.tileService?.prepare({
        panoId: target.panoId,
        heading: nmpzFrame.heading,
        bounds: displaySize,
        players: nmpzViewers ?? [],
        stillWanted,
      });
      if (!stillWanted()) return target;
      return {
        ...target,
        nmpzFrame: {
          ...nmpzFrame,
          displaySize,
          ...(tiles !== undefined && { tiles }),
          ...(tilePlan && { tilePlan }),
        },
      };
    } else if (withBots) await deps.prepareStartViews(target, stillWanted);
    return target;
  };
}
