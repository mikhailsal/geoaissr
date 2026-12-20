import { frameTap, movingViews } from './client';
import { FrameMeter, type FrameReading } from './frame-meter';

const STORAGE_KEY = 'geoaissr.frame-meter.v1';

function saved(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

/** The frame meter beside the game version: shown or hidden per browser, off by default. */
class FrameMeterSwitch {
  enabled = $state(saved());
  reading = $state<FrameReading | null>(null);

  toggle(): void {
    this.enabled = !this.enabled;
    try {
      if (this.enabled) localStorage.setItem(STORAGE_KEY, 'on');
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private browsing may refuse storage; the meter then lasts until the page reloads.
    }
  }
}

export const frameMeter = new FrameMeterSwitch();

// One sampler for the entire page, including the directory and nested dialogs.
export function startFrameMeter(): () => void {
  return $effect.root(() => {
    $effect(() => {
      if (frameMeter.enabled) return watchFrames();
    });
  });
}

/** Counts frames and publishes a reading every second. Returns the function that stops it. */
function watchFrames(): () => void {
  const meter = new FrameMeter(performance.now(), movingViews());
  frameTap.call = (id) => {
    meter.figure(id);
  };
  let frame = requestAnimationFrame(function tick() {
    meter.page(movingViews());
    frame = requestAnimationFrame(tick);
  });
  const timer = setInterval(() => {
    frameMeter.reading = meter.sample(performance.now(), movingViews());
  }, 1000);
  return () => {
    frameTap.call = null;
    cancelAnimationFrame(frame);
    clearInterval(timer);
    frameMeter.reading = null;
  };
}
