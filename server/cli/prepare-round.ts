import { planNmpzTiles, type LevelPanorama } from '../../shared/nmpz-tiles.ts';
import type { createStreetViewTiles } from '../images/street-view-tiles.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import { requiresLockedViewer } from '../engine/dejavu-match.ts';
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

/** Locked views have bounds and heading, but no usable still or tile fallback. */
function lockedFrame(size: FrameSize, displaySize: FrameSize, heading: number) {
  return { ...size, displaySize, heading, url: '', jpeg: Buffer.alloc(0) };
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
      const displaySize = nmpzDisplaySize ?? nmpzSize;
      const { opening } = target;
      const locked = opening && requiresLockedViewer(opening);
      if (opening && locked && !withBots) {
        return { ...target, nmpzFrame: lockedFrame(nmpzSize, displaySize, opening.heading) };
      }
      const nmpzFrame = await deps.prepareNmpzFrame?.(target, nmpzSize, stillWanted, manualRetry);
      if (!stillWanted()) return target;
      if (!nmpzFrame) throw new Error('Не удалось подготовить кадр NMPZ');
      // Locked human viewers use the SDK; this frame is only for bots.
      if (locked) {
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
