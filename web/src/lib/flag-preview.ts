import { flagPreviewBounds } from './flag-geometry';
import { prefersReducedMotion } from './keys';
import '../styles/flag-preview.css';

let current: { closing: boolean; dismiss(): void; remove(): void } | undefined;

function consume(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function flagTarget(event: MouseEvent): HTMLImageElement | undefined {
  const target = event.target;
  return target instanceof HTMLImageElement && target.hasAttribute('data-country-flag')
    ? target
    : undefined;
}

/** Delegate once, ahead of picker focus changes, button activation and outside-click handlers. */
export function installFlagPreviews(): void {
  function press(event: MouseEvent): void {
    if (event.button === 0 && (flagTarget(event) || (current && !current.closing))) consume(event);
  }
  window.addEventListener('pointerdown', press, true);
  window.addEventListener('mousedown', press, true);
  window.addEventListener(
    'click',
    (event) => {
      const source = flagTarget(event);
      if (current && !current.closing) {
        // Preserve keyboard activation of the host, which never targets the decorative image.
        if (event.detail !== 0 || source) consume(event);
        current.dismiss();
      } else if (source) {
        consume(event);
        current?.remove();
        openFlag(source);
      }
    },
    true,
  );
}

/** The shutter hands off input before its leaves are unmounted. Skip even a pending outro. */
export function removeFlagPreview(): void {
  current?.remove();
}

function openFlag(source: HTMLImageElement): void {
  const dialog = source.closest('dialog');
  const preview = new Image();
  preview.className = 'flag-preview';
  preview.dataset.testid = 'flag-preview';
  preview.popover = 'manual';
  preview.alt = '';
  preview.src = source.src;
  preview.draggable = false;
  (dialog ?? document.body).append(preview);
  preview.showPopover();

  const lifetime = new AbortController();
  const { signal } = lifetime;
  function remove(): void {
    if (signal.aborted) return;
    lifetime.abort();
    preview.remove();
    current = undefined;
  }
  function dismiss(): void {
    if (!current || current.closing) return;
    current.closing = true;
    preview.style.pointerEvents = 'none';
    if (!motion || prefersReducedMotion()) {
      remove();
      return;
    }
    motion.onfinish = remove;
    motion.reverse();
  }

  current = { closing: false, dismiss, remove };
  function position(): void {
    positionFlag(source, preview, remove);
  }
  position();
  if (signal.aborted) return;
  const motion = prefersReducedMotion()
    ? null
    : preview.animate([{ transform: 'var(--collapsed)' }, { transform: 'none' }], {
        duration: 150,
        easing: 'ease-out',
        fill: 'both',
      });
  watchSource(source, position, remove, signal);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || current?.closing) return;
      consume(event);
      dismiss();
    },
    { capture: true, signal },
  );
  // Native closedby="any" can issue a separate cancel request on a backdrop tap.
  dialog?.addEventListener('cancel', consume, { capture: true, signal });
  dialog?.addEventListener('close', remove, { signal });
}

function positionFlag(
  source: HTMLImageElement,
  preview: HTMLImageElement,
  remove: () => void,
): void {
  const flag = source.getBoundingClientRect();
  const visual = window.visualViewport;
  const viewport = {
    left: visual?.offsetLeft ?? 0,
    top: visual?.offsetTop ?? 0,
    width: visual?.width ?? document.documentElement.clientWidth,
    height: visual?.height ?? document.documentElement.clientHeight,
  };
  if (
    !flag.width ||
    !flag.height ||
    flag.right <= viewport.left ||
    flag.bottom <= viewport.top ||
    flag.left >= viewport.left + viewport.width ||
    flag.top >= viewport.top + viewport.height
  ) {
    remove();
    return;
  }
  const { left, top, width, height } = flagPreviewBounds(flag, viewport);
  const x = flag.left - left + (flag.width - width) / 2;
  const y = flag.top - top + (flag.height - height) / 2;
  preview.style.left = `${left}px`;
  preview.style.top = `${top}px`;
  preview.style.width = `${width}px`;
  preview.style.height = `${height}px`;
  preview.style.setProperty(
    '--collapsed',
    `translate(${x}px, ${y}px) scale(${flag.width / width})`,
  );
}

function watchSource(
  source: HTMLImageElement,
  position: () => void,
  remove: () => void,
  signal: AbortSignal,
): void {
  // IntersectionObserver also accounts for clipping by nested scrollers.
  const visibility = new IntersectionObserver(
    (entries) => {
      if (!entries.at(-1)?.intersectionRatio) remove();
    },
    { threshold: [0, Number.EPSILON] },
  );
  const size = new ResizeObserver(position);
  const replacement = new MutationObserver(remove);
  visibility.observe(source);
  size.observe(source);
  replacement.observe(source, { attributeFilter: ['src'] });
  signal.addEventListener('abort', () => {
    visibility.disconnect();
    size.disconnect();
    replacement.disconnect();
  });
  window.addEventListener('scroll', position, { capture: true, signal });
  window.addEventListener('resize', position, { signal });
  window.visualViewport?.addEventListener('scroll', position, { signal });
  window.visualViewport?.addEventListener('resize', position, { signal });
}
