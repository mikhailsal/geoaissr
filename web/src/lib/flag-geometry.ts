type Bounds = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/** Both rectangles are in client coordinates, including when the visual viewport is offset. */
export function flagPreviewBounds(flag: Bounds, viewport: Bounds): Bounds {
  const scale = Math.min(4, viewport.width / flag.width, viewport.height / flag.height);
  const width = flag.width * scale;
  const height = flag.height * scale;
  const left = flag.left + (flag.width - width) / 2;
  const top = flag.top + (flag.height - height) / 2;
  return {
    left: Math.max(viewport.left, Math.min(left, viewport.left + viewport.width - width)),
    top: Math.max(viewport.top, Math.min(top, viewport.top + viewport.height - height)),
    width,
    height,
  };
}
