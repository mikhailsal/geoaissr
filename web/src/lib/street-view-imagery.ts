import { watchCanvasDraws } from './canvas-draws';

// Street View's OK is a metadata result, not a tile-ready event. Inspect only
// surfaces the SDK already mounted. Never request tiles or mutate its contexts.
type Surface = HTMLImageElement | HTMLCanvasElement;

// Only an all-zero RGB buffer can be the automatic WebGL clear. Distinguish
// this from a flat loading colour or a read error, which must still fail.
function pixelStamp(surface: Surface | HTMLVideoElement): number | null | undefined {
  try {
    const probe = document.createElement('canvas');
    probe.width = 8;
    probe.height = 6;
    const context = probe.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(surface, 0, 0, probe.width, probe.height);
    const { data } = context.getImageData(0, 0, probe.width, probe.height);
    // Ignore transparent overlays and uniform loading fills. Only a transient
    // change detector survives the read, never pixels or a serialized frame.
    const lightness: number[] = [];
    let stamp = 0;
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i + 3] ?? 0) < 240) continue;
      const red = data[i] ?? 0;
      const green = data[i + 1] ?? 0;
      const blue = data[i + 2] ?? 0;
      lightness.push(2 * red + 3 * green + blue);
      stamp = (Math.imul(stamp, 31) + (red << 16) + (green << 8) + blue) | 0;
    }
    if (lightness.every((value) => value === 0)) return undefined;
    if (lightness.length < 32) return null;
    lightness.sort((a, b) => a - b);
    // A small control painted on a flat background isn't enough.
    return (lightness.at(-5) ?? 0) - (lightness[4] ?? 0) >= 12 ? stamp : null;
  } catch {
    // A protected, lost or unreadable drawing buffer cannot prove exposure.
    return null;
  }
}

function stamp(surface: Surface): string | number | null | undefined {
  if (surface instanceof HTMLCanvasElement) {
    if (surface.width < 128 || surface.height < 128) return null;
    return pixelStamp(surface);
  }
  if (!surface.complete || surface.naturalWidth < 128 || surface.naturalHeight < 128) return null;
  // Inline placeholders can have the same dimensions as real tiles. Remote
  // images may be cross-origin: use their successful load and intrinsic size.
  if (/^(data|blob):/.test(surface.currentSrc)) return pixelStamp(surface);
  return surface.currentSrc || null;
}

function visibleArea(surface: Surface): DOMRect | null {
  if (surface.closest('button, a, [role="button"], [role="toolbar"], [role="link"]')) return null;
  if (
    typeof surface.checkVisibility === 'function' &&
    !surface.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
    return null;
  const rect = surface.getBoundingClientRect();
  if (rect.width < 64 || rect.height < 64 || getComputedStyle(surface).visibility !== 'visible')
    return null;
  return rect;
}

export function matchesPov(
  pov: google.maps.StreetViewPov,
  expected: google.maps.StreetViewPov,
): boolean {
  return (
    Math.abs(((pov.heading - expected.heading + 540) % 360) - 180) <= 0.001 &&
    Math.abs(pov.pitch - expected.pitch) <= 0.001
  );
}

export function matchesCamera(
  pano: google.maps.StreetViewPanorama,
  expected: google.maps.StreetViewPov,
  zoom: number,
): boolean {
  return (
    matchesPov(pano.getPov(), expected) &&
    typeof pano.getZoom === 'function' &&
    Math.abs(pano.getZoom() - zoom) <= 0.001
  );
}

// The reusable viewer may still contain the previous panorama at setPano.
// A locked viewer gets a fresh host and needs no previous-frame snapshot.
export function streetViewImagery(host: HTMLElement, opening: () => boolean, replaced = false) {
  const previous = new Set<string | number>();
  const surfaces = () => host.querySelectorAll<Surface>('img, canvas');
  if (replaced) {
    for (const surface of surfaces()) {
      // Pending tiles from the previous request may finish after the switch.
      if (surface instanceof HTMLImageElement && !surface.complete) {
        const url = surface.currentSrc || surface.src;
        if (url && !/^(data|blob):/.test(url)) previous.add(url);
      }
      const id = stamp(surface);
      if (id != null) previous.add(id);
    }
  }
  const draws = watchCanvasDraws(host, (source) => {
    if (!opening()) return false;
    const id = pixelStamp(source);
    return id != null && !previous.has(id);
  });
  // The SDK can fire OK and then draw synchronously on an existing canvas.
  // Sample once after that stack, before presentation can clear the buffer.
  const sampleAfterStatus = (current: () => boolean): void => {
    queueMicrotask(() => {
      if (current()) draws.sample();
    });
  };
  const ready = (): boolean => {
    const box = host.getBoundingClientRect();
    const left = Math.max(0, box.left);
    const top = Math.max(0, box.top);
    const width = Math.min(window.innerWidth, box.right) - left;
    const height = Math.min(window.innerHeight, box.bottom) - top;
    // Allow a tiled image renderer as well as one full-size canvas. Require
    // coverage across the viewer, not a loaded logo or a corner control.
    const covered = new Set<number>();
    for (const surface of surfaces()) {
      const rect = visibleArea(surface);
      if (!rect) continue;
      const id = stamp(surface);
      if (id === undefined) {
        if (!(surface instanceof HTMLCanvasElement && draws.has(surface))) continue;
      } else {
        if (id === null || previous.has(id)) continue;
        // The SDK's RAF may run between our draw observer and this visibility
        // check. Preserve that direct sample for the other side of the paint.
        if (surface instanceof HTMLCanvasElement) draws.remember(surface);
      }
      for (let i = 0; i < 9; i++) {
        const x = left + (width * (1 + (i % 3))) / 4;
        const y = top + (height * (1 + Math.floor(i / 3))) / 4;
        if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) covered.add(i);
      }
      if (covered.size >= 5) return true;
    }
    return false;
  };
  return { opening, ready, sampleAfterStatus, stop: draws.stop };
}

export type StreetViewImagery = ReturnType<typeof streetViewImagery>;
