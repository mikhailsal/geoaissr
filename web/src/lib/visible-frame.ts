import type { StreetViewImagery } from './street-view-imagery';

export interface ReadyFrame {
  element: HTMLElement;
  current?: () => boolean;
  imagery?: StreetViewImagery;
}

// The first callback runs *before* paint. Wait for a second animation frame,
// verifying the provider and the uncovered surface on both sides of that paint.
export function afterPaint(
  visible: () => boolean,
  report: () => void,
  request = requestAnimationFrame,
  cancel = cancelAnimationFrame,
): () => void {
  let active = true;
  let id = request(() => {
    if (!active || !visible()) return;
    id = request(() => {
      if (active && visible()) report();
    });
  });
  return () => {
    active = false;
    cancel(id);
  };
}

export function watchFrame(
  { element, current, imagery }: ReadyFrame,
  report: () => void,
): () => void {
  let retry: number | undefined;
  const visible = (): boolean => {
    if (document.hidden || !element.isConnected) return false;
    if ((current && !current()) || (imagery && !imagery.opening())) {
      imagery?.stop();
      return false;
    }
    if (
      typeof element.checkVisibility === 'function' &&
      !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
    // A top-layer dialog makes the scene inert without changing its layout.
    // SDK draws and dialog removal need not fire status, resize or close events.
    if (document.querySelector('dialog[open]') || (imagery && !imagery.ready())) {
      retry = window.setTimeout(schedule, 100);
      return false;
    }
    const rect = element.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.right > 0 &&
      rect.bottom > 0 &&
      rect.left < window.innerWidth &&
      rect.top < window.innerHeight &&
      getComputedStyle(element).visibility === 'visible'
    );
  };
  let cancel: (() => void) | undefined;
  const schedule = (): void => {
    window.clearTimeout(retry);
    cancel?.();
    if (!document.hidden)
      cancel = afterPaint(visible, () => {
        imagery?.stop();
        report();
      });
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(element);
  schedule();
  document.addEventListener('visibilitychange', schedule);
  document.addEventListener('close', schedule, true);
  return () => {
    window.clearTimeout(retry);
    cancel?.();
    observer.disconnect();
    document.removeEventListener('visibilitychange', schedule);
    document.removeEventListener('close', schedule, true);
  };
}
