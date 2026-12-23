import { flagPreviewBounds } from './flag-geometry';
import { prefersReducedMotion } from './keys';
import '../styles/flag-preview.css';

const TAP_DRIFT = 4;

let current:
  { source: HTMLImageElement; closing: boolean; dismiss(): void; remove(): void } | undefined;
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
  const source = flagTarget(event);
  if (!source && (!current || current.closing)) return;
  // A small drift can retarget the click to the enclosing button. Wait for the click
  // rather than opening here: a touch scroll cancels the pointer instead.
  if (event.isPrimary) {
    pending = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      source,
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
      Math.hypot(x - pending.x, y - pending.y) > TAP_DRIFT &&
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
  // Two rows can show the same country. Only the original image toggles its preview.
  if (source?.isConnected && (current?.closing || current?.source !== source)) {
    current?.remove();
    openFlag(source);
  } else {
    current?.dismiss();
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

/** Shutter handoff releases input immediately, even during an outro. */
export function removeFlagPreview(): void {
  pending = undefined;
  current?.remove();
}

function dismissForScroll(): void {
  // A release after scrolling must neither reopen the flag nor click its parent.
  if (pending) pending.source = undefined;
  current?.remove();
}

// Gestures on the top-layer image may never scroll the panel underneath it.
function watchPreviewScroll(preview: HTMLImageElement, signal: AbortSignal): void {
  const options = { passive: true, signal };
  preview.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && (event.deltaX !== 0 || event.deltaY !== 0)) dismissForScroll();
    },
    options,
  );
  let start: Touch | null = null;
  preview.addEventListener(
    'touchstart',
    ({ touches }) => {
      start = touches.length === 1 ? touches.item(0) : null;
    },
    options,
  );
  preview.addEventListener(
    'touchmove',
    ({ touches }) => {
      if (touches.length !== 1) start = null;
      const touch = touches.item(0);
      if (!start || !touch || touch.identifier !== start.identifier) return;
      if (Math.hypot(touch.clientX - start.clientX, touch.clientY - start.clientY) > TAP_DRIFT) {
        dismissForScroll();
      }
    },
    options,
  );
}

function openFlag(source: HTMLImageElement): void {
  const participant = source.closest('.rounds-matrix thead tr')?.querySelector('.sticky-col');
  const initial = measureFlag(source, participant);
  if (!initial) return;
  let placement = initial;
  const dialog = source.closest('dialog');
  const preview = new Image();
  preview.className = 'flag-preview';
  preview.dataset.testid = 'flag-preview';
  preview.popover = 'manual';
  preview.alt = '';
  preview.src = source.src;
  preview.draggable = false;
  placeFlag(preview, initial);
  (dialog ?? document.body).append(preview);
  preview.showPopover();

  const lifetime = new AbortController();
  const { signal } = lifetime;
  function remove(): void {
    if (signal.aborted) return;
    lifetime.abort();
    motion?.cancel();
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
    preview.style.setProperty('--collapsed', placement.collapsed);
    motion.onfinish = remove;
    motion.reverse();
  }

  current = { source, closing: false, dismiss, remove };
  const motion = prefersReducedMotion() ? null : zoomFlag(preview, initial.collapsed);
  function position(): void {
    const next = measureFlag(source, participant);
    if (!next) {
      remove();
      return;
    }
    // Only an active zoom needs a new endpoint when the source moves or resizes.
    if (next.collapsed !== placement.collapsed && motion?.playState === 'running') {
      preview.style.setProperty('--collapsed', next.collapsed);
    }
    placeFlag(preview, next, placement);
    placement = next;
  }
  watchSource(source, position, remove, signal);
  watchPreviewScroll(preview, signal);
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

function zoomFlag(preview: HTMLImageElement, collapsed: string): Animation {
  preview.style.setProperty('--collapsed', collapsed);
  return preview.animate([{ transform: 'var(--collapsed)' }, { transform: 'none' }], {
    duration: 150,
    easing: 'ease-out',
    fill: 'backwards',
  });
}

type Placement = ReturnType<typeof flagPreviewBounds> & { collapsed: string };

function measureFlag(
  source: HTMLImageElement,
  participant: Element | null | undefined,
): Placement | undefined {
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
    return undefined;
  }
  const bounds = flagPreviewBounds(flag, viewport);
  const x = flag.left - bounds.left + (flag.width - bounds.width) / 2;
  const y = flag.top - bounds.top + (flag.height - bounds.height) / 2;
  return {
    ...bounds,
    collapsed: `translate(${x}px, ${y}px) scale(${flag.width / bounds.width})`,
  };
}

function placeFlag(preview: HTMLImageElement, next: Placement, previous?: Placement): void {
  if (next.width !== previous?.width) preview.style.width = `${next.width}px`;
  if (next.height !== previous?.height) preview.style.height = `${next.height}px`;
  // Keep tracking independent of the zoom's animated transform.
  if (!previous || next.left !== previous.left || next.top !== previous.top) {
    preview.style.translate = `${next.left}px ${next.top}px`;
  }
}

function watchSource(
  source: HTMLImageElement,
  position: () => void,
  remove: () => void,
  signal: AbortSignal,
): void {
  const openedAt = performance.now();
  function onScroll(event: Event): void {
    // scrollIntoView can queue a scroll before the click that opens this preview.
    if (event.timeStamp < openedAt) return;
    dismissForScroll();
  }
  let frame: number | undefined;
  function schedule(): void {
    if (signal.aborted || frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      position();
    });
  }
  // IntersectionObserver also accounts for clipping by nested scrollers.
  const visibility = new IntersectionObserver(
    (entries) => {
      if (!entries.at(-1)?.intersectionRatio) remove();
    },
    { threshold: [0, Number.EPSILON] },
  );
  const size = new ResizeObserver(schedule);
  const changes = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'attributes')) remove();
    else schedule();
  });
  visibility.observe(source);
  size.observe(source);
  changes.observe(source, { attributeFilter: ['src'] });
  // Filtering can move a retained keyed option without scrolling or resizing it.
  const list = source.closest('[role="listbox"]');
  if (list) changes.observe(list, { childList: true });
  signal.addEventListener('abort', () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    visibility.disconnect();
    size.disconnect();
    changes.disconnect();
  });
  window.addEventListener('scroll', onScroll, { capture: true, passive: true, signal });
  window.addEventListener('resize', schedule, { signal });
  window.visualViewport?.addEventListener('scroll', onScroll, { passive: true, signal });
  window.visualViewport?.addEventListener('resize', schedule, { signal });
}
