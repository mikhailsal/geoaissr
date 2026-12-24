import { PANO_LOAD_TIMEOUT_MS } from '$shared/round-timing';

// Sample before presentation, even while covered. A one-off draw can precede
// the first usable video frame and WebGL may discard it before uncover. Keep
// the detached stream for draws made later in the same animation frame.
function watchDraw(
  canvas: HTMLCanvasElement,
  accept: (source: HTMLCanvasElement | HTMLVideoElement) => boolean,
): () => void {
  const video = document.createElement('video');
  let stream: MediaStream | undefined;
  let callback: number | undefined;
  const stopStream = (): void => {
    video.removeEventListener('loadeddata', firstFrame);
    if (callback !== undefined) video.cancelVideoFrameCallback(callback);
    stream?.getTracks().forEach((track) => {
      track.stop();
    });
    stream = undefined;
    video.srcObject = null;
  };
  const stop = (): void => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timeout);
    stopStream();
  };
  const beforePaint = (): void => {
    if (accept(canvas)) stop();
    else frame = requestAnimationFrame(beforePaint);
  };
  let frame = requestAnimationFrame(beforePaint);
  const timeout = window.setTimeout(stop, PANO_LOAD_TIMEOUT_MS);
  const firstFrame = (): void => {
    if (stream && accept(video)) stop();
  };
  const sample = (): void => {
    if (!stream) return;
    if (accept(video)) stop();
    else callback = video.requestVideoFrameCallback(sample);
  };
  try {
    stream = canvas.captureStream();
    video.muted = true;
    video.playsInline = true;
    video.addEventListener('loadeddata', firstFrame, { once: true });
    video.srcObject = stream;
    callback = video.requestVideoFrameCallback(sample);
    void video.play().catch(stopStream);
  } catch {
    stopStream();
  }
  return stop;
}

// Ask for attributes only *after* a successful sample proves the provider
// already owns the context. Asking on a new canvas could claim it for WebGL.
// A cleared 2D or preserved surface really is blank; don't reuse its old draw.
function discardsBuffer(canvas: HTMLCanvasElement): boolean {
  try {
    const gl = canvas.getContext('webgl') ?? canvas.getContext('webgl2');
    return gl?.getContextAttributes()?.preserveDrawingBuffer === false;
  } catch {
    return false;
  }
}

function observeCanvas(
  canvas: HTMLCanvasElement,
  painted: (source: HTMLCanvasElement | HTMLVideoElement) => boolean,
  lost: () => void,
) {
  const { width, height } = canvas;
  const sameSize = () => canvas.width === width && canvas.height === height;
  let ready = false;
  const accept = (source: HTMLCanvasElement | HTMLVideoElement): boolean => {
    if (!sameSize()) return false;
    if (
      source instanceof HTMLVideoElement &&
      (source.videoWidth !== width || source.videoHeight !== height)
    )
      return false;
    if (!painted(source)) return false;
    ready = true;
    return true;
  };
  const stop = accept(canvas) ? undefined : watchDraw(canvas, accept);
  canvas.addEventListener('webglcontextlost', lost);
  return {
    sample: () => {
      if (!ready && accept(canvas)) stop?.();
    },
    remember: () => {
      if (ready || !sameSize()) return;
      ready = true;
      stop?.();
    },
    has: () => ready && sameSize() && discardsBuffer(canvas),
    stop: () => {
      stop?.();
      canvas.removeEventListener('webglcontextlost', lost);
    },
  };
}

// Observe before setPano, including the SDK adding a canvas and drawing in the
// same task. A positive result belongs only to this canvas, size and request.
export function watchCanvasDraws(
  host: HTMLElement,
  painted: (source: HTMLCanvasElement | HTMLVideoElement) => boolean,
) {
  const watched = new Map<HTMLCanvasElement, ReturnType<typeof observeCanvas>>();
  const forget = (canvas: HTMLCanvasElement): void => {
    watched.get(canvas)?.stop();
    watched.delete(canvas);
  };
  const refresh = (): void => {
    for (const canvas of watched.keys()) {
      if (!host.contains(canvas)) forget(canvas);
    }
    for (const canvas of host.querySelectorAll('canvas')) {
      if (watched.has(canvas) || canvas.width < 128 || canvas.height < 128) continue;
      const lost = (): void => {
        forget(canvas);
      };
      watched.set(canvas, observeCanvas(canvas, painted, lost));
    }
  };
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes' && change.target instanceof HTMLCanvasElement)
        forget(change.target);
    }
    refresh();
  });
  observer.observe(host, { childList: true, subtree: true, attributeFilter: ['width', 'height'] });
  refresh();
  return {
    sample: () => {
      for (const [canvas, draw] of watched) {
        if (host.contains(canvas)) draw.sample();
      }
    },
    remember: (canvas: HTMLCanvasElement) => {
      watched.get(canvas)?.remember();
    },
    has: (canvas: HTMLCanvasElement) => watched.get(canvas)?.has() === true,
    stop: () => {
      observer.disconnect();
      for (const canvas of watched.keys()) forget(canvas);
    },
  };
}
