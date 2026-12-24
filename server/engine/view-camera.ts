import { NMPZ_FOV, NMPZ_PITCH } from '../../shared/nmpz.ts';
import type { RoomState } from './types.ts';

export function projectRoundCamera(
  state: RoomState,
  viewerId: string,
  target: NonNullable<RoomState['loadingOrActive']>['target'],
) {
  if (!target) return {};
  const { opening, panoId, fakeSceneIndex } = target;
  const visible = opening ? { opening } : {};
  if (target.nmpzFrame) {
    const { width, height, heading, url, displaySize, tiles } = target.nmpzFrame;
    const player = state.players[viewerId];
    const participating =
      player?.connected &&
      !player.leftRoom &&
      !player.isSpectator &&
      state.loadingOrActive?.humanGuesses[viewerId] !== undefined;
    const tilePlan = state.fakeMode
      ? target.nmpzFrame.tilePlan
      : participating
        ? tiles?.forViewer(viewerId, true)
        : undefined;
    return {
      ...visible,
      ...(opening &&
        (opening.horizontalFov !== NMPZ_FOV || opening.pitch !== NMPZ_PITCH) && {
          panoId,
          fakeSceneIndex,
        }),
      nmpzFrame: {
        width,
        height,
        heading,
        url,
        ...(displaySize && { displaySize }),
        ...(tilePlan && { tilePlan }),
        ...(!state.fakeMode && tiles === undefined && { panoramaId: target.panoId }),
        ...(!state.fakeMode && tiles !== undefined && !tilePlan && { hdUnavailable: true }),
      },
    };
  }
  return { ...visible, panoId, fakeSceneIndex };
}
