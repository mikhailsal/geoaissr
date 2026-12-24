import { NMPZ_PITCH, NMPZ_STREET_VIEW_ZOOM } from '$shared/nmpz';
import { loadGoogleMapsLibraries } from './maps-loader';
import {
  matchesCamera,
  matchesPov,
  streetViewImagery,
  type StreetViewImagery,
} from './street-view-imagery';

const CAMERA_INPUTS = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'mousedown',
  'mousemove',
  'mouseup',
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'wheel',
  'click',
  'dblclick',
  'keydown',
  'keyup',
] as const;

function blockCameraInput(event: Event): void {
  // Leave Google's attribution and report links usable and allow focus to leave the viewer.
  if (event.target instanceof Element && event.target.closest('a[href]')) return;
  event.stopImmediatePropagation();
  if (!(event instanceof KeyboardEvent) || !['Tab', 'Escape'].includes(event.key)) {
    event.preventDefault();
  }
}

interface FixedCamera {
  panoramaId: string;
  heading: number;
}

/** Mount an independent viewer; do not reuse or preload the regular, interactive panorama. */
export async function mountNmpzPanorama(
  apiKey: string,
  container: HTMLElement,
  { panoramaId, heading }: FixedCamera,
  signal: AbortSignal,
  onStatus: (ready: boolean, current: () => boolean, imagery: StreetViewImagery) => void,
): Promise<void> {
  const { streetViewLib, coreLib } = await loadGoogleMapsLibraries(apiKey);
  if (signal.aborted) return;
  const host = document.createElement('div');
  host.style.width = '100%';
  host.style.height = '100%';
  container.replaceChildren(host);
  for (const type of CAMERA_INPUTS) {
    container.addEventListener(type, blockCameraInput, { capture: true, passive: false, signal });
  }
  const pov = { heading, pitch: NMPZ_PITCH };
  const pano = new streetViewLib.StreetViewPanorama(host, {
    pano: panoramaId,
    pov,
    zoom: NMPZ_STREET_VIEW_ZOOM,
    disableDefaultUI: true,
    addressControl: false,
    showRoadLabels: false,
    linksControl: false,
    clickToGo: false,
    scrollwheel: false,
    disableDoubleClickZoom: true,
    motionTracking: false,
    motionTrackingControl: false,
  });
  const pinCamera = (): void => {
    if (pano.getPano() !== panoramaId) {
      if (pano.getStatus() === 'OK') pano.setPano(panoramaId);
      return;
    }
    if (!matchesPov(pano.getPov(), pov)) pano.setPov(pov);
    if (Math.abs(pano.getZoom() - NMPZ_STREET_VIEW_ZOOM) > 0.001)
      pano.setZoom(NMPZ_STREET_VIEW_ZOOM);
  };
  const opening = () =>
    pano.getPano() === panoramaId && matchesCamera(pano, pov, NMPZ_STREET_VIEW_ZOOM);
  const imagery = streetViewImagery(host, opening);
  const currentFrame = (): boolean =>
    !signal.aborted && pano.getStatus() === 'OK' && pano.getPano() === panoramaId;
  const status = (): void => {
    if (signal.aborted) return;
    pinCamera();
    const state = pano.getStatus();
    if (currentFrame()) {
      imagery.sampleAfterStatus(currentFrame);
      onStatus(true, currentFrame, imagery);
    } else if (state === 'UNKNOWN_ERROR' || state === 'ZERO_RESULTS')
      onStatus(false, currentFrame, imagery);
  };
  const listeners = ['pano_changed', 'pov_changed', 'zoom_changed'].map((name) =>
    pano.addListener(name, pinCamera),
  );
  listeners.push(pano.addListener('status_changed', status));
  const resize = new ResizeObserver(() => {
    coreLib.event.trigger(pano, 'resize');
    pinCamera();
  });
  resize.observe(host);
  signal.addEventListener(
    'abort',
    () => {
      imagery.stop();
      resize.disconnect();
      for (const listener of listeners) listener.remove();
      pano.setVisible(false);
      host.remove();
    },
    { once: true },
  );
  // Some loads are already available by the first status read.
  status();
}
