<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { buildStreetViewUrl } from '../lib/maps-loader';
  import { orderReplayEntries, type ReplayStandings } from '../lib/replay-standings';
  import FinalBotCard from './FinalBotCard.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ResultsMap from './ResultsMap.svelte';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  type FinalRoundView = NonNullable<ClientViewState['final']>['rounds'][number];

  let {
    rounds,
    standings,
    growth,
    loadBotCard,
  }: {
    rounds: FinalRoundView[];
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

<section class="panel replay" aria-labelledby={titleId}>
  <header class="heading">
    <h2 id={titleId}>Разбор партии</h2>
  </header>
  {#if round}
    <div class="rounds" role="group" aria-label="Раунд">
      {#each rounds as item (item.roundNumber)}
        <button
          class="btn"
          aria-label={`Раунд ${item.roundNumber} · ${item.countryNameRu}`}
          aria-pressed={round.roundNumber === item.roundNumber}
          onclick={() => {
            selectRound(item.roundNumber);
          }}>{item.roundNumber}</button
        >
      {/each}
    </div>
    <div class="location">
      <span>
        <strong>{round.countryNameRu}</strong>
        <RoundGrowthTag roundNumber={round.roundNumber} settings={growth} />
      </span>
      <a
        href={buildStreetViewUrl(round.targetLat, round.targetLng)}
        target="_blank"
        rel="noopener noreferrer"
      >
        Панорама <ExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
    <div class="map">
      <!-- Like the statistics replay, this map always draws local country outlines:
           a Google map here would spend map quota that no screen reports. -->
      <ResultsMap
        offline
        roundNumber={round.roundNumber}
        targetLat={round.targetLat}
        targetLng={round.targetLng}
        countryNameRu={round.countryNameRu}
        {entries}
        selectedEntryId={selectedId}
        revealNowCount={entries.length}
        onSelectEntry={(id: string) => {
          selectedId = id;
        }}
      />
    </div>
    <div class="answers">
      <h3 class="score-heading">Счёт после раунда</h3>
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
      {#if selected?.isAi}
        {@const activeRound = round.roundNumber}
        <FinalBotCard
          entry={selected}
          roundNumber={activeRound}
          {loadBotCard}
          onClose={closeBotCard}
        />
      {/if}
    </div>
  {:else}
    <p class="empty">Раунды этой партии не сохранились.</p>
  {/if}
</section>

<style>
  .replay {
    min-width: 0;
    overflow: hidden;
  }
  .heading {
    padding: var(--sp-4);
  }
  h2 {
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    margin: 0;
  }
  .rounds {
    display: flex;
    gap: var(--sp-2);
    flex-wrap: wrap;
    padding: 0 var(--sp-4) var(--sp-2);
  }
  .rounds .btn {
    min-width: var(--control-h);
    padding-inline: var(--sp-2);
  }
  [aria-pressed='true'] {
    border-color: var(--paper-dim);
    background: var(--asphalt-700);
  }
  .location {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: 0 var(--sp-4);
  }
  .location a {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--control-h);
    color: var(--paper);
  }
  .map {
    border-block: 1px solid var(--line);
    height: clamp(285px, 45dvh, 480px);
  }
  .answers,
  .empty {
    padding: var(--sp-3) var(--sp-4);
  }
  .score-heading {
    margin: 0 var(--sp-2) var(--sp-1);
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
</style>
