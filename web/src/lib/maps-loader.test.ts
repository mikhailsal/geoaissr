import { expect, test, mock, spyOn } from 'bun:test';
import { Loader } from '@googlemaps/js-api-loader';
import {
  buildGuessMapOptions,
  buildLightMapOptions,
  buildPinElement,
  buildStreetViewUrl,
  loadGoogleMapsLibraries,
  mountReusableStreetView,
} from './maps-loader';

// Value: protects=exact pano URL and coordinates; fails_when=query keys or values change;
// why_new=no existing URL contract test; seam=none; no_claim=external coverage or page availability.
test('builds a Street View URL', () => {
  expect(buildStreetViewUrl(-12.5, 45.125)).toBe(
    'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-12.5,45.125',
  );
});

// Value: protects=pin resets, circular shape, target click and English Loader; fails_when=styles, click or language regress;
// why_new=no existing pin or language unit contract; seam=buildPinElement (non-test caller: createPinOverlay in maps-loader.ts);
// no_claim=inline CSS does not prove browser cascade.
test('configures compact pins and English maps', async () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  let callback: ((event: { stopPropagation: () => void }) => void) | undefined;
  const createButton = () => ({
    style: {},
    addEventListener: (_type: string, cb: typeof callback) => {
      callback = cb;
    },
  });
  Object.assign(globalThis, { document: { createElement: createButton }, window: {} });
  const loader = spyOn(Loader.prototype, 'importLibrary').mockImplementation(function (
    this: Loader,
  ) {
    expect(this.options.language).toBe('en');
    return Promise.resolve({}) as never;
  });
  try {
    const click = mock(() => {});
    const pin = buildPinElement({
      id: 'target',
      lat: 0,
      lng: 0,
      fillHex: '',
      inkHex: '',
      label: 'Target',
      isTarget: true,
      onClick: click,
    });
    expect(pin.type).toBe('button');
    expect(pin.title).toBe('Target');
    expect(pin.ariaLabel).toBe('Target');
    expect(pin.style.width).toBe(pin.style.height);
    expect(pin.style.minHeight).toBe('0');
    expect(pin.style.minWidth).toBe('0');
    expect(pin.style.lineHeight).toBe('1');
    expect(pin.style.boxSizing).toBe('border-box');
    expect(pin.style.cursor).toBe('pointer');
    callback?.({ stopPropagation: () => {} });
    expect(click).toHaveBeenCalledTimes(1);
    const ai = buildPinElement({
      id: 'ai',
      lat: 0,
      lng: 0,
      fillHex: '',
      inkHex: '',
      label: 'AI',
      isAi: true,
    });
    expect(ai.style.borderRadius).not.toBe('5px');
    expect(ai.style.width).toBe(ai.style.height);
    await loadGoogleMapsLibraries('test-key');
    expect(loader).toHaveBeenCalledTimes(3);
    // Blink can expire between requesting the SDK and attaching the camera.
    const host = document.createElement('div');
    let wanted = true;
    const pending = mountReusableStreetView('test-key', host, true, () => wanted);
    wanted = false;
    expect(await pending).toBeNull();
  } finally {
    loader.mockRestore();
    Object.assign(globalThis, { document: originalDocument, window: originalWindow });
  }
});

// Value: protects=crosshair pointer over the guess map, grabbing hand while dragging, and Google's
// place icons left on; fails_when=the cursors are dropped or a style hides places again;
// why_new=no test covered the map options; seam=buildGuessMapOptions (non-test caller:
// mountReusableGuessMap); no_claim=does not render a Google map.
test('gives the guess map a crosshair pointer and keeps places of interest', () => {
  const guess = buildGuessMapOptions();
  expect(guess.draggableCursor).toBe('crosshair');
  expect(guess.draggingCursor).toBe('grabbing');
  expect(guess.clickableIcons).toBe(false);
  expect(guess.cameraControl).toBe(false);
  expect(guess.styles).toBeUndefined();
  expect(buildLightMapOptions().draggableCursor).toBeUndefined();
});
