import {
  ASSET_CDN_META,
  ORBIT_ENGINE_BOOTSTRAP,
  ORBIT_WORKER_BOOTSTRAP,
} from '$shared/build-assets';
import workerUrl from './worker?worker&url';
import {
  connectOrbitTelemetry,
  orbitError,
  orbitFrame,
  workerLocationError,
  type PaintInfo,
} from './telemetry';
import type { StageEngine } from './engine';
import type { StageMessage, StageState, Surface } from './types';

interface View {
  canvas: HTMLCanvasElement;
  target: CanvasRenderingContext2D | ImageBitmapRenderingContext | null;
  state: StageState | null;
  look: string;
  revision: number;
  slot?: WorkerSlot;
}

type Frame = { id: number; revision: number; image: ImageBitmap; renderer: string };
const views = new Map<number, View>();
interface WorkerSlot {
  worker: Worker;
  users: number;
  info?: PaintInfo;
}
const workers: WorkerSlot[] = [];
let nextId = 1;
let workerLimit = 0;
let engine: StageEngine | null = null;
let generation = 0;
let fallbackLoading = false;
connectOrbitTelemetry({ views, workers, main: () => engine?.info });

/** Set while the frame meter is shown: it is called for every frame a view presents. */
export const frameTap: { call: ((id: number) => void) | null } = { call: null };

/** The views whose figures animate: on screen and not held still by reduced motion. */
export function movingViews(): number[] {
  return [...views]
    .filter(([, view]) => view.state?.visible && !view.state.reduced)
    .map(([id]) => id);
}

function present(
  id: number,
  revision: number,
  image: Surface | ImageBitmap,
  renderer: string,
): void {
  const view = views.get(id);
  if (!view || !view.state?.visible || view.revision !== revision) return;
  const { canvas } = view;
  view.target ??=
    (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap
      ? canvas.getContext('bitmaprenderer')
      : null) ?? canvas.getContext('2d');
  if (!view.target) return;
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width;
    canvas.height = image.height;
  }
  if ('transferFromImageBitmap' in view.target) {
    if (image instanceof ImageBitmap) view.target.transferFromImageBitmap(image);
    else if ('transferToImageBitmap' in image)
      view.target.transferFromImageBitmap(image.transferToImageBitmap());
    else return;
  } else {
    view.target.globalCompositeOperation = 'copy';
    view.target.drawImage(image, 0, 0);
  }
  if (canvas.dataset.avatarRenderer !== renderer) canvas.dataset.avatarRenderer = renderer;
  frameTap.call?.(id);
  orbitFrame(id);
}

function stopWorkers(): void {
  for (const slot of workers) slot.worker.terminate();
  workers.length = 0;
  workerLimit = 0;
  for (const view of views.values()) delete view.slot;
}

async function loadEngine(): Promise<typeof import('./engine')> {
  try {
    return await import('./engine');
  } catch (error) {
    if (new URL(import.meta.url).origin === location.origin) throw error;
    const local = new URL(ORBIT_ENGINE_BOOTSTRAP, location.origin).href;
    return import(/* @vite-ignore */ local) as Promise<typeof import('./engine')>;
  }
}

function workerFailed(error: unknown): void {
  orbitError('worker', error);
  void fallback('Avatar worker failed; switching to main thread');
}

async function fallback(message: string): Promise<void> {
  stopWorkers();
  if (fallbackLoading || engine || !views.size) return;
  fallbackLoading = true;
  orbitError('fallback', new Error(message));
  const version = generation;
  try {
    const { StageEngine } = await loadEngine();
    if (generation !== version || !views.size) return;
    engine = new StageEngine(
      () =>
        typeof OffscreenCanvas === 'function'
          ? new OffscreenCanvas(1, 1)
          : document.createElement('canvas'),
      present,
      true,
      () => {
        orbitError('context_lost', new Error('Main-thread avatar WebGL context lost'));
      },
    );
    for (const [id, view] of views)
      engine.update({ id, revision: view.revision, state: view.state });
  } finally {
    if (generation === version) fallbackLoading = false;
  }
}

function workerEntry(): string {
  if (!document.querySelector(`meta[name="${ASSET_CDN_META}"]`)) return workerUrl;
  // A document can start only a same-origin module worker.
  const name = workerUrl.split('/').at(-1) ?? '';
  return ORBIT_WORKER_BOOTSTRAP + '?file=' + encodeURIComponent(name);
}

function startWorker(): WorkerSlot {
  const worker = new Worker(workerEntry(), { type: 'module' });
  const slot: WorkerSlot = { worker, users: 0 };
  workers.push(slot);
  worker.onmessage = ({
    data,
  }: MessageEvent<Frame | { ready: PaintInfo } | { contextLost: true }>) => {
    if ('contextLost' in data) {
      if (workers.includes(slot))
        orbitError('context_lost', new Error('Worker avatar WebGL context lost'));
      return;
    }
    if ('ready' in data) {
      slot.info = data.ready;
      if (!workerLimit && workers[0] === slot) {
        // Hardware WebGL shares one context. CPU rasterizers work independently by avatar.
        workerLimit =
          data.ready.renderer === 'software'
            ? Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 2))
            : 1;
        for (const [id, view] of views) send(id, view);
      }
      return;
    }
    try {
      if (views.get(data.id)?.slot === slot)
        present(data.id, data.revision, data.image, data.renderer);
    } finally {
      data.image.close();
    }
  };
  worker.onerror = (event) => {
    if (workers.includes(slot)) workerFailed(event.error ?? workerLocationError(event));
  };
  worker.onmessageerror = () => {
    if (workers.includes(slot))
      workerFailed(new Error('Avatar worker message could not be decoded'));
  };
  return slot;
}

function workerFor(view: View): Worker {
  if (!view.slot) {
    const lightest = workers.reduce((a, b) => (a.users <= b.users ? a : b));
    view.slot = lightest.users > 0 && workers.length < workerLimit ? startWorker() : lightest;
    view.slot.users++;
  }
  return view.slot.worker;
}

function send(id: number, view: View): void {
  const message: StageMessage = { id, revision: view.revision, state: view.state };
  if (engine) engine.update(message);
  else if (workerLimit && (view.state?.visible || view.slot)) {
    try {
      workerFor(view).postMessage(message);
    } catch (error) {
      workerFailed(error);
    }
  }
}

export function mountStage(canvas: HTMLCanvasElement) {
  const id = nextId++;
  const view: View = { canvas, target: null, state: null, look: '', revision: 0 };
  views.set(id, view);
  if (views.size === 1) {
    try {
      if (typeof OffscreenCanvas === 'function') startWorker();
      else void fallback('OffscreenCanvas unavailable; switching to main thread');
    } catch (error) {
      workerFailed(error);
    }
  }
  return {
    update(state: StageState) {
      const look = JSON.stringify(state.appearance);
      if (look !== view.look) {
        view.look = look;
        view.revision++;
        delete canvas.dataset.avatarRenderer;
      }
      view.state = state;
      send(id, view);
    },
    destroy() {
      view.state = null;
      send(id, view);
      if (view.slot && --view.slot.users === 0 && workers.length > 1) {
        view.slot.worker.terminate();
        workers.splice(workers.indexOf(view.slot), 1);
      }
      views.delete(id);
      if (!views.size) {
        generation++;
        fallbackLoading = false;
        stopWorkers();
        engine?.dispose();
        engine = null;
      }
    },
  };
}
