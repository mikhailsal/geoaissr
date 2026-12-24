import type { ReaderProps } from './journal-reader';

type Origin = Pick<ReaderProps, 'initialId' | 'opener' | 'fallback'>;

// The canvas has no focusable pins and Google replaces its buttons on selection.
// On the standings tab the answer table is absent; keep focus on that tab.
export function roundJournalOrigin(
  { id, name }: { id: string; name: string },
  trigger?: HTMLButtonElement,
): Origin {
  const focused = document.activeElement;
  const pin = focused instanceof HTMLButtonElement && focused.ariaLabel === name ? focused : null;
  return {
    initialId: id,
    opener: trigger ?? pin,
    fallback: () =>
      document.querySelector<HTMLButtonElement>(`button[data-journal-for="${CSS.escape(id)}"]`) ??
      document.getElementById('match-standings-tab'),
  };
}
