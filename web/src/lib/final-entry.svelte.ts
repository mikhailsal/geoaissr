import type { ClientViewState } from '$shared/protocol';

// Track the transition above the keyed Final screen so remounts leave readers in place.
export function trackFinalEntry(getView: () => ClientViewState | null): void {
  let resultsMatch: string | undefined;
  $effect(() => {
    const view = getView();
    const entering = view?.phase === 'FINAL' && view.matchId === resultsMatch;
    resultsMatch = view?.phase === 'ROUND_RESULTS' ? view.matchId : undefined;
    if (!entering) return;

    const winner = document.querySelector<HTMLElement>('.final-page h2.winner-line');
    if (!winner) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (!document.querySelector('dialog:modal')) winner.focus({ preventScroll: true });
  });
}
