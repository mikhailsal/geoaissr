import { flagPreviewBounds } from './flag-geometry';
import { prefersReducedMotion } from './keys';
import '../styles/flag-preview.css';

let current: { closing: boolean; dismiss(): void; remove(): void } | undefined;
let pending:
  { pointerId: number; x: number; y: number; source: HTMLImageElement | undefined } | undefined;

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

function press(event: PointerEvent): void {
  if (event.button !== 0) return;
  if (event.isPrimary) pending = undefined;
  const dismissing = current && !current.closing;
  const source = flagTarget(event);
  if (!dismissing && !source) return;
  // A small drift can retarget the click to the enclosing button. Wait for the click
  // rather than opening here: a touch scroll cancels the pointer instead.
  if (event.isPrimary) {
    pending = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      source: dismissing ? undefined : source,
    };
  }
  consume(event);
}

function release(event: PointerEvent): void {
  if (!pending || pending.pointerId !== event.pointerId) return;
  if (pending.source) {
    const { clientX: x, clientY: y } = event;
    // Touch capture can keep targeting the image even after the pointer leaves it.
    if (
      Math.hypot(x - pending.x, y - pending.y) > 4 &&
      document.elementFromPoint(x, y) !== pending.source
    ) {
      // Still consume the click, which may land on an ancestor of both options.
      pending.source = undefined;
    }
    return;
  }
  // Disabled controls can suppress click entirely. Keep the press reserved in case
  // a child still generates a compatibility click after the preview disappears.
  if (event.target instanceof Element && event.target.closest(':disabled')) current?.dismiss();
}

function activate(event: MouseEvent): void {
  // Keyboard activation of a host has no click count and must reach the host.
  const pointer = event.detail !== 0;
  const origin = pointer ? pending : undefined;
  if (pointer) pending = undefined;
  const source = origin ? origin.source : flagTarget(event);
  if (origin || source || (pointer && current && !current.closing)) consume(event);
  if (current && !current.closing) {
    current.dismiss();
  } else if (source?.isConnected) {
    current?.remove();
    openFlag(source);
  }
}

/** Delegate once, ahead of picker focus changes, button activation and outside-click handlers. */
export function installFlagPreviews(): void {
  window.addEventListener('pointerdown', press, true);
  window.addEventListener('pointerup', release, true);
  window.addEventListener(
    'pointercancel',
    (event) => {
      if (pending?.pointerId === event.pointerId) pending = undefined;
    },
    true,
  );
  window.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === 0 && (pending || flagTarget(event) || (current && !current.closing))) {
        consume(event);
      }
    },
    true,
  );
  window.addEventListener('click', activate, true);
}

/** The shutter hands off input before its leaves are unmounted. Skip even a pending outro. */
export function removeFlagPreview(): void {
  pending = undefined;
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
  const participant = source.closest('.rounds-matrix thead tr')?.querySelector('.sticky-col');
  function position(): void {
    positionFlag(source, preview, remove, participant);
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
  participant: Element | null | undefined,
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
    // IntersectionObserver cannot see the opaque sticky cell covering its own row.
    (participant && flag.right <= participant.getBoundingClientRect().right) ||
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
  const changes = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'attributes')) remove();
    else position();
  });
  visibility.observe(source);
  size.observe(source);
  changes.observe(source, { attributeFilter: ['src'] });
  // Filtering can move a retained keyed option without scrolling or resizing it.
  const list = source.closest('[role="listbox"]');
  if (list) changes.observe(list, { childList: true });
  signal.addEventListener('abort', () => {
    visibility.disconnect();
    size.disconnect();
    changes.disconnect();
  });
  window.addEventListener('scroll', position, { capture: true, signal });
  window.addEventListener('resize', position, { signal });
  window.visualViewport?.addEventListener('scroll', position, { signal });
  window.visualViewport?.addEventListener('resize', position, { signal });
}
