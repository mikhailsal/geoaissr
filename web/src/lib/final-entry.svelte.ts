import { tick } from 'svelte';
import type { ClientViewState } from '$shared/protocol';

// Track the transition above the keyed Final screen so remounts leave readers in place.
export function trackFinalEntry(getView: () => ClientViewState | null): {
  readonly editing: boolean;
  open(trigger: HTMLElement): void;
  close(restoreFocus?: boolean): void;
} {
  let resultsMatch: string | undefined;
  let editing = $state(false);
  let returnTarget: HTMLElement | undefined;

  $effect(() => {
    const view = getView();
    const entering = view?.phase === 'FINAL' && view.matchId === resultsMatch;
    resultsMatch = view?.phase === 'ROUND_RESULTS' ? view.matchId : undefined;
    if (!entering) return;

    const winner = document.querySelector<HTMLElement>('.final-page h2.winner-line');
    if (!winner) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // The profile dialog can outlive the round-results button that opened it.
    if (returnTarget && !returnTarget.isConnected) returnTarget = winner;
    if (!document.querySelector('dialog:modal')) winner.focus({ preventScroll: true });
  });

  return {
    get editing() {
      return editing;
    },
    open(trigger) {
      returnTarget = trigger;
      editing = true;
    },
    close(restoreFocus = true) {
      editing = false;
      void tick().then(() => {
        if (editing) return;
        if (restoreFocus) returnTarget?.focus();
        returnTarget = undefined;
      });
    },
  };
}
