import type { StageState } from './types';

export interface PixelSize {
  w: number;
  h: number;
}

type View = Pick<StageState, 'width' | 'height'>;

/** The size one figure is drawn at: its view's size, with the longer side capped at `limit`. */
export function figureSize(view: View, limit: number): PixelSize {
  const scale = Math.min(1, limit / Math.max(view.width, view.height));
  return {
    w: Math.max(1, Math.round(view.width * scale)),
    h: Math.max(1, Math.round(view.height * scale)),
  };
}

/** One canvas size that holds every figure: the widest width and the tallest height. */
export function sharedSize(views: readonly View[], limit: number): PixelSize {
  const size = { w: 1, h: 1 };
  for (const view of views) {
    const { w, h } = figureSize(view, limit);
    size.w = Math.max(size.w, w);
    size.h = Math.max(size.h, h);
  }
  return size;
}
