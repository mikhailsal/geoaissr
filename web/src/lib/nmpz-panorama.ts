import type { Opening } from '$shared/dejavu';
import { atOpening, fixedCameraLock, sdkCamera } from './camera-geometry';
import { loadGoogleMapsLibraries } from './maps-loader';
import { streetViewImagery, type StreetViewImagery } from './street-view-imagery';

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
  'keypress',
] as const;

function blockCameraInput(event: Event): void {
  // Leave Google's attribution and report links usable and allow focus to leave the viewer.
  const link = event.target instanceof Element && event.target.closest('a[href]');
  // Preserve the native link action without forwarding it to the SDK's handlers.
  event.stopImmediatePropagation();
  if (event instanceof KeyboardEvent) {
    if (['Tab', 'Escape'].includes(event.key) || (link && event.key === 'Enter')) return;
  } else if (link && event.type !== 'wheel') return;
  event.preventDefault();
}

interface FixedCamera {
  panoramaId: string;
  opening: Opening;
  reserve?: (signal: AbortSignal) => Promise<boolean>;
}

/** Mount an independent viewer; do not reuse or preload the regular, interactive panorama. */
export async function mountNmpzPanorama(
  apiKey: string,
  container: HTMLElement,
  { panoramaId, opening, reserve }: FixedCamera,
  signal: AbortSignal,
  onStatus: (status: string, current: () => boolean, imagery: StreetViewImagery) => void,
): Promise<void> {
  const { streetViewLib, coreLib } = await loadGoogleMapsLibraries(apiKey);
  if (reserve && !signal.aborted && !(await reserve(signal)))
    throw new Error('Panorama quota unavailable');
  if (signal.aborted) return;
  const host = document.createElement('div');
  host.style.width = '100%';
  host.style.height = '100%';
  container.replaceChildren(host);
  for (const type of CAMERA_INPUTS) {
    container.addEventListener(type, blockCameraInput, { capture: true, passive: false, signal });
  }
  const camera = sdkCamera(opening);
  const pano = new streetViewLib.StreetViewPanorama(host, {
    pano: panoramaId,
    ...camera,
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
  const pinCamera = fixedCameraLock(pano, panoramaId, opening);
  const atStart = () => pano.getPano() === panoramaId && atOpening(pano, opening);
  const imagery = streetViewImagery(host, atStart);
  const current = () => !signal.aborted && pano.getStatus() === 'OK' && atStart();
  const status = (): void => {
    if (signal.aborted) return;
    pinCamera();
    const state = pano.getStatus();
    if (current()) imagery.sampleAfterStatus(current);
    else if (state !== 'UNKNOWN_ERROR' && state !== 'ZERO_RESULTS') return;
    onStatus(state, current, imagery);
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
