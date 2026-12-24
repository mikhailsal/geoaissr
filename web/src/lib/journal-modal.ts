/** Keep the current layout width when the page scrollbar disappears. */
export function lockJournalPage(): () => void {
  const root = document.documentElement;
  const { overflow, scrollbarGutter } = root.style;
  if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable';
  root.style.overflow = 'hidden';
  return () => {
    root.style.overflow = overflow;
    root.style.scrollbarGutter = scrollbarGutter;
  };
}

/** Modal inertness excludes the page but Tab at an endpoint can still leave for browser UI. */
export function wrapJournalFocus(event: KeyboardEvent): void {
  const dialog = event.currentTarget;
  if (event.key !== 'Tab' || !(dialog instanceof HTMLDialogElement)) return;
  if (!(event.target instanceof HTMLElement) || event.target.closest('dialog') !== dialog) return;
  const stops = Array.from(
    dialog.querySelectorAll<HTMLElement>('button, summary, [tabindex="0"]'),
  ).filter(
    (item) =>
      item.closest('dialog') === dialog &&
      item.tabIndex >= 0 &&
      !item.matches(':disabled') &&
      item.getClientRects().length > 0,
  );
  const first = stops[0];
  const last = stops.at(-1);
  const boundary = event.shiftKey ? first : last;
  // A click can focus the short story (tabindex=-1) beyond the last stop.
  const direction = event.shiftKey
    ? Node.DOCUMENT_POSITION_PRECEDING
    : Node.DOCUMENT_POSITION_FOLLOWING;
  if (
    event.target === dialog ||
    !boundary ||
    !(event.target.compareDocumentPosition(boundary) & direction)
  ) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

/** Short cards don't need a redundant keyboard stop. Observe both viewport and story changes. */
export function focusableJournalScroll(node: HTMLElement) {
  const observer = new ResizeObserver(() => {
    node.tabIndex = node.scrollHeight > node.clientHeight ? 0 : -1;
  });
  observer.observe(node);
  if (node.firstElementChild) observer.observe(node.firstElementChild);
  return {
    destroy: () => {
      observer.disconnect();
    },
  };
}
