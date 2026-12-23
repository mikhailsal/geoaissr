<script lang="ts">
  import type { DisplayRound } from '../lib/country-bonus';
  import { tick } from 'svelte';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { orderReplayEntries, type ReplayStandings } from '../lib/replay-standings';
  import FinalBotCard from './FinalBotCard.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ReplayMap from './ReplayMap.svelte';

  type FinalRoundView = NonNullable<ClientViewState['final']>['rounds'][number];

  let {
    rounds,
    standings,
    growth,
    loadBotCard,
  }: {
    rounds: DisplayRound<FinalRoundView>[];
    standings: ReplayStandings;
    /** Lobby settings cannot change before the match leaves the final screen. */
    growth: RoundGrowthSettings;
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
  } = $props();

  let roundNumber = $state(1);
  let selectedId = $state<string | null>(null);
  const round = $derived(rounds.find((row) => row.roundNumber === roundNumber) ?? rounds[0]);
  const entries = $derived(round?.entries ?? []);
  const roundStandings = $derived(round ? standings.get(round.roundNumber) : undefined);
  const orderedEntries = $derived(orderReplayEntries(entries, roundStandings));
  const selected = $derived(entries.find((entry) => entry.id === selectedId));
  const titleId = $props.id();

  let region: HTMLElement;
  export function openRound(next: number): void {
    selectRound(next);
    region.focus();
    region.scrollIntoView({ block: 'start' });
  }

  function selectRound(next: number): void {
    roundNumber = next;
    selectedId = null;
  }

  function closeBotCard(): void {
    const id = selectedId;
    selectedId = null;
    void tick().then(() => {
      if (!selectedId) document.getElementById(`${titleId}-answer-${id ?? ''}`)?.focus();
    });
  }
</script>

<section bind:this={region} tabindex="-1" class="panel replay" aria-labelledby={titleId}>
  <ReplayMap
    {titleId}
    {round}
    {rounds}
    {growth}
    {entries}
    selectedEntryId={selectedId}
    onSelectRound={selectRound}
    onSelectEntry={(id: string) => {
      selectedId = id;
    }}
  >
    {#if round}
      {#each orderedEntries as entry (entry.id)}
        <ReplayAnswer
          id={`${titleId}-answer-${entry.id}`}
          player={entry}
          answer={entry}
          standing={roundStandings?.get(entry.id)}
          selected={entry.id === selectedId}
          onclick={() => {
            selectedId = entry.id;
          }}
        />
      {/each}
    {/if}
  </ReplayMap>
  {#if round}
    {#if selected?.isAi}
      {@const activeRound = round.roundNumber}
      <FinalBotCard
        entry={selected}
        roundNumber={activeRound}
        {loadBotCard}
        onClose={closeBotCard}
      />
    {/if}
  {:else}
    <p class="empty">Раунды этой партии не сохранились.</p>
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
