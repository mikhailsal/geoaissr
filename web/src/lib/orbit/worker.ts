import { StageEngine } from './engine';
import type { StageMessage } from './types';

const engine = new StageEngine(
  () => new OffscreenCanvas(1, 1),
  (id, revision, surface, renderer) => {
    if (!(surface instanceof OffscreenCanvas)) return;
    const image = surface.transferToImageBitmap();
    self.postMessage({ id, revision, image, renderer }, { transfer: [image] });
  },
  false,
  () => {
    try {
      self.postMessage({ contextLost: true });
    } catch {
      // Reporting a lost context is best-effort.
    }
  },
);
self.onmessage = (event: MessageEvent<StageMessage>) => {
  engine.update(event.data);
};
self.postMessage({ ready: engine.info });
