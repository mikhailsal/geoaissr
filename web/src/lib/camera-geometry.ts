import type { Opening } from '$shared/dejavu';
import { NMPZ_FOV, NMPZ_PITCH } from '../../../shared/nmpz';

// A JPEG (and the matching tile renderer) represents only the standard fixed view.
export function requiresLockedViewer(opening: Opening): boolean {
  return opening.horizontalFov !== NMPZ_FOV || opening.pitch !== NMPZ_PITCH;
}

// Street View's nominal horizontal field halves with each zoom step. Aspect
// ratio changes the vertical extent, not the angle we request across the width.
export function sdkCamera({ heading, pitch, horizontalFov }: Opening) {
  return { pov: { heading, pitch }, zoom: Math.log2(180 / horizontalFov) };
}

type Viewer = Pick<google.maps.StreetViewPanorama, 'getPov' | 'getZoom' | 'setPov' | 'setZoom'>;

// Leave room for floating point error when wrapping a difference of exactly 0.1°.
const TOLERANCE = 0.1 + 1e-12;

export function restoreOpening(viewer: Pick<Viewer, 'setPov' | 'setZoom'>, opening: Opening): void {
  const { pov, zoom } = sdkCamera(opening);
  viewer.setPov(pov);
  viewer.setZoom(zoom);
}

export function atOpening(viewer: Viewer, opening: Opening): boolean {
  const { heading, pitch } = viewer.getPov();
  const delta = (heading - opening.heading) % 360;
  return (
    Math.abs(((delta + 540) % 360) - 180) <= TOLERANCE &&
    Math.abs(pitch - opening.pitch) <= TOLERANCE &&
    Math.abs(180 / 2 ** viewer.getZoom() - opening.horizontalFov) <= TOLERANCE
  );
}

// SDK setters may emit synchronous changes; never bounce between reset handlers.
export function fixedCameraLock(
  viewer: Viewer & Pick<google.maps.StreetViewPanorama, 'getPano' | 'setPano' | 'getStatus'>,
  id: string,
  opening: Opening,
): () => void {
  let resetting = false;
  return () => {
    if (resetting || viewer.getStatus() !== 'OK') return;
    resetting = true;
    try {
      if (viewer.getPano() !== id) viewer.setPano(id);
      if (viewer.getPano() === id && !atOpening(viewer, opening)) restoreOpening(viewer, opening);
    } finally {
      resetting = false;
    }
  };
}
