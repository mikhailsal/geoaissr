<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import { formatDistanceRu, formatPointsRu } from '../i18n/format';
  import { buildStreetViewUrl } from '../lib/maps-loader';
  import Avatar from './Avatar.svelte';
  import FinalBotCard from './FinalBotCard.svelte';
  import ResultsMap from './ResultsMap.svelte';

  type FinalRoundView = NonNullable<ClientViewState['final']>['rounds'][number];

  let {
    rounds,
    loadBotCard,
  }: {
    rounds: FinalRoundView[];
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
  } = $props();

  let roundNumber = $state(1);
  let selectedId = $state<string | null>(null);
  const round = $derived(rounds.find((row) => row.roundNumber === roundNumber) ?? rounds[0]);
  const entries = $derived(round?.entries ?? []);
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
    <p>Каждый раунд: карта, отметки и ответы участников.</p>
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
      <strong>{round.countryNameRu}</strong>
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
      {#each entries as entry (entry.id)}
        <button
          class="answer"
          id={`${titleId}-answer-${entry.id}`}
          aria-pressed={entry.id === selectedId}
          onclick={() => {
            selectedId = entry.id;
          }}
        >
          <Avatar name={entry.name} colorId={entry.color} isAi={entry.isAi} size="sm" />
          <span class="name">{entry.name}<small>{entry.isAi ? 'ИИ' : 'Игрок'}</small></span>
          <span class="result">
            {formatPointsRu(entry.roundScore)}
            <small>
              {entry.distanceKm !== null ? formatDistanceRu(entry.distanceKm) : 'Без ответа'}
            </small>
          </span>
        </button>
      {/each}
      {#if selected?.isAi}
        {@const activeRound = round.roundNumber}
        <FinalBotCard
          entry={selected}
          roundNumber={activeRound}
          {loadBotCard}
          onClose={closeBotCard}
        />
      {:else if selected}
        <div class="explanation" aria-live="polite">
          <h3>{selected.name}</h3>
          {#if selected.lat !== null && selected.lng !== null}
            <p class="muted">{selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}</p>
          {:else}
            <p class="muted">Без ответа</p>
          {/if}
        </div>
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
  p {
    margin: var(--sp-1) 0 0;
  }
  .heading p,
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  .muted {
    color: var(--paper-dim);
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
  .answer {
    display: flex;
    width: 100%;
    align-items: center;
    gap: var(--sp-2);
    color: inherit;
    text-align: start;
    border: 1px solid transparent;
    border-bottom-color: var(--line);
    border-radius: var(--radius-sm);
    background: none;
    padding: var(--sp-2);
    cursor: pointer;
  }
  .answer:hover,
  .answer[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .answer[aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  .name {
    flex: 1;
    overflow-wrap: anywhere;
  }
  small {
    display: block;
  }
  .result {
    text-align: end;
  }
  .explanation {
    padding: var(--sp-3) var(--sp-2) var(--sp-2);
    overflow-wrap: anywhere;
  }
  .explanation h3 {
    font-size: var(--text-base);
    margin: 0;
  }
  .explanation p {
    white-space: pre-wrap;
  }
</style>
