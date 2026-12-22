export function createPopoverInteraction(root: () => HTMLElement) {
  let hovering = $state(false);
  let focused = $state(false);
  let pinned = $state(false);
  let dismissed = $state(false);
  const open = $derived(!dismissed && (hovering || focused || pinned));

  function dismiss() {
    pinned = false;
    dismissed = true;
  }

  return {
    get open() {
      return open;
    },
    pointerDown: (event: PointerEvent) => {
      if (!root().contains(event.target as Node)) dismiss();
    },
    keyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !open) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    },
    pointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      hovering = true;
      dismissed = false;
    },
    pointerLeave: (event: PointerEvent) => {
      if (event.pointerType === 'mouse') hovering = false;
    },
    focus: () => {
      focused = true;
      dismissed = false;
    },
    blur: () => {
      focused = false;
    },
    toggle: () => {
      if (pinned) dismiss();
      else {
        pinned = true;
        dismissed = false;
      }
    },
  };
}
