<script lang="ts">
  import { resultText } from '../i18n/results';

  import type { DisplayRound } from '../lib/country-bonus';
  import type { ClientViewState } from '$shared/protocol';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { orderReplayEntries, type ReplayStandings } from '../lib/replay-standings';
  import type { ReplayInspection } from '../lib/replay-inspection.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ReplayMap from './ReplayMap.svelte';

  type FinalRoundView = NonNullable<ClientViewState['final']>['rounds'][number];

  let {
    rounds,
    standings,
    growth,
    inspection,
  }: {
    rounds: DisplayRound<FinalRoundView>[];
    standings: ReplayStandings;
    /** Lobby settings cannot change before the match leaves the final screen. */
    growth: RoundGrowthSettings;
    inspection: ReplayInspection;
  } = $props();

  let roundNumber = $state(1);
  const round = $derived(rounds.find((row) => row.roundNumber === roundNumber) ?? rounds[0]);
  const entries = $derived(round?.entries ?? []);
  const roundStandings = $derived(round ? standings.get(round.roundNumber) : undefined);
  const orderedEntries = $derived(orderReplayEntries(entries, roundStandings));

  let region: HTMLElement;
  export function openRound(next: number): void {
    selectRound(next);
    region.focus();
    region.scrollIntoView({ block: 'start' });
  }

  function selectRound(next: number): void {
    roundNumber = next;
    inspection.changeRound();
  }
</script>

<section bind:this={region} tabindex="-1" class="panel replay" aria-labelledby={inspection.titleId}>
  <ReplayMap
    titleId={inspection.titleId}
    {round}
    {rounds}
    {growth}
    {entries}
    selectedEntryId={inspection.selectedId}
    onSelectRound={selectRound}
    onSelectEntry={(id: string) => {
      const entry = entries.find((item) => item.id === id);
      if (round && entry) inspection.selectEntry(round.roundNumber, entry, null);
    }}
  >
    {#if round}
      {#each orderedEntries as entry (entry.id)}
        <ReplayAnswer
          id={inspection.answerId(entry.id)}
          player={entry}
          answer={entry}
          standing={roundStandings?.get(entry.id)}
          selected={entry.id === inspection.selectedId}
          onclick={(button: HTMLButtonElement) => {
            inspection.selectEntry(round.roundNumber, entry, button);
          }}
        />
      {/each}
    {/if}
  </ReplayMap>
  {#if !round}
    <p class="empty">{resultText.noRounds}</p>
  {/if}
</section>

<style>
  .replay {
    container-type: inline-size;
    min-width: 0;
    overflow: hidden;
  }
  .empty {
    padding: var(--sp-3) var(--sp-4);
  }
</style>
