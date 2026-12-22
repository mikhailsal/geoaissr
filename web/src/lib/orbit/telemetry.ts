import type { RendererInfo } from '$shared/telemetry';
import { cleanTelemetryStack } from '../../../../shared/telemetry-sanitize';

export type PaintInfo = Omit<RendererInfo, 'workers'>;
type Source = 'worker' | 'fallback' | 'context_lost';
interface Handlers {
  frame: (id: number) => void;
  error: (source: Source, error: unknown) => void;
}
interface StageSources {
  views: ReadonlyMap<
    number,
    {
      state: { visible: boolean; reduced: boolean } | null;
      canvas: { width: number; height: number };
    }
  >;
  workers: readonly { info?: PaintInfo }[];
  main: () => PaintInfo | undefined;
}

// The client owns the collections. Read them on demand, without retaining disposed canvases
// or importing the Vite worker entry point into the collector.
let stage: StageSources | undefined;
export function connectOrbitTelemetry(sources: StageSources): void {
  stage = sources;
}

export function readRenderer(): RendererInfo | null {
  if (!stage) return null;
  const { workers } = stage;
  const info = workers.find((slot) => slot.info)?.info ?? stage.main();
  return info ? { ...info, workers: workers.length } : null;
}

export function avatarSnapshot(): {
  ids: number[];
  visibleCount?: number;
  width: number;
  height: number;
} {
  let visibleCount = 0;
  const ids: number[] = [];
  let width = 0;
  let height = 0;
  if (stage) {
    for (const [id, { state, canvas }] of stage.views) {
      if (!state?.visible) continue;
      visibleCount++;
      if (!state.reduced) ids.push(id);
      if (canvas.width * canvas.height > width * height) {
        width = canvas.width;
        height = canvas.height;
      }
    }
  }
  const snapshot = { ids, width, height };
  return visibleCount === ids.length ? snapshot : { ...snapshot, visibleCount };
}

const listeners: Handlers[] = [];
export function subscribeOrbitTelemetry(handlers: Handlers): () => void {
  listeners.push(handlers);
  return () => {
    const index = listeners.indexOf(handlers);
    if (index >= 0) listeners.splice(index, 1);
  };
}

export function orbitFrame(id: number): void {
  for (let i = listeners.length - 1; i >= 0; i--) {
    try {
      listeners[i]?.frame(id);
    } catch {
      // A broken observer must not interrupt painting.
    }
  }
}

export function orbitError(source: Source, error: unknown): void {
  for (const handler of listeners) {
    try {
      handler.error(source, error);
    } catch {
      // Worker recovery must not depend on telemetry.
    }
  }
}

// The parent usually receives only the worker's location, not its Error object.
export function workerLocationError({
  message,
  filename,
  lineno,
  colno,
}: Pick<ErrorEvent, 'message' | 'filename' | 'lineno' | 'colno'>): Error {
  const error = new Error(message);
  error.stack =
    filename && lineno > 0 && !/\s/.test(filename)
      ? cleanTelemetryStack(`at ${filename}:${lineno}:${colno}`)
      : '';
  return error;
}
