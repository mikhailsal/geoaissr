export interface ReadyFrame {
  element: HTMLElement;
  current?: () => boolean;
}

// The first callback runs *before* paint. Wait for a second animation frame,
// verifying the provider and the uncovered surface on both sides of that paint.
export function afterPaint(
  visible: () => boolean,
  report: () => void,
  request = requestAnimationFrame,
  cancel = cancelAnimationFrame,
): () => void {
  let id = request(() => {
    if (!visible()) return;
    id = request(() => {
      if (visible()) report();
    });
  });
  return () => {
    cancel(id);
  };
}

export function watchFrame({ element, current }: ReadyFrame, report: () => void): () => void {
  const visible = (): boolean => {
    if (document.hidden || !element.isConnected || (current && !current())) return false;
    if (
      typeof element.checkVisibility === 'function' &&
      !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return false;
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
    cancel?.();
    if (!document.hidden) cancel = afterPaint(visible, report);
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(element);
  document.addEventListener('visibilitychange', schedule);
  return () => {
    cancel?.();
    observer.disconnect();
    document.removeEventListener('visibilitychange', schedule);
  };
}
