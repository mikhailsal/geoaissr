<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { StatisticsMatchDetail } from '$shared/statistics';
  import { formatDistanceRu, formatPointsRu } from '../i18n/format';
  import { buildStreetViewUrl } from '../lib/maps-loader';
  import { fetchArchivedFrame, formatMatchDate, formatStatsMode } from '../lib/statistics';
  import Avatar from './Avatar.svelte';
  import BotCard from './BotCard.svelte';
  import ResultsMap from './ResultsMap.svelte';

  let {
    match,
    profileToken,
    browserMapsKey,
    fakeMode,
    onMapLoaded,
    onClientError,
  }: {
    match: StatisticsMatchDetail;
    profileToken: string;
    browserMapsKey: string | null;
    fakeMode: boolean;
    onMapLoaded: () => void;
    onClientError: (source: 'maps_js' | 'map', code: string, message: string) => void;
  } = $props();

  let roundNumber = $state(1);
  let selectedId = $state<string | null>(null);
  const round = $derived(
    match.rounds.find((row) => row.roundNumber === roundNumber) ?? match.rounds[0],
  );
  const answers = $derived(round?.answers ?? []);
  const pins = $derived(
    answers.flatMap((answer) => {
      const player = match.participants.find((row) => row.id === answer.id);
      return player ? [{ ...player, ...answer }] : [];
    }),
  );
  const entries = $derived.by(() => {
    if (round?.hasArchivedAnswers) return pins.map((pin) => ({ ...pin, answer: pin }));
    return match.participants.map((player) => ({
      ...player,
      answer: answers.find((answer) => answer.id === player.id),
    }));
  });
  const selected = $derived(pins.find((entry) => entry.id === selectedId));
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
    <p>{formatMatchDate(match.endedAt)} · {formatStatsMode(match.map, match.moveEnabled)}</p>
  </header>
  {#if round}
    <div class="rounds" role="group" aria-label="Раунд">
      {#each match.rounds as item (item.roundNumber)}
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
      <ResultsMap
        {browserMapsKey}
        {fakeMode}
        roundNumber={round.roundNumber}
        targetLat={round.targetLat}
        targetLng={round.targetLng}
        countryNameRu={round.countryNameRu}
        entries={pins}
        selectedEntryId={selectedId}
        revealNowCount={pins.length}
        onSelectEntry={(id: string) => {
          selectedId = id;
        }}
        {onMapLoaded}
        {onClientError}
      />
    </div>
    <div class="answers">
      {#if !round.hasArchivedAnswers}
        <p class="muted">В этой старой партии отметки игроков не сохранились.</p>
      {/if}
      {#each entries as entry (entry.id)}
        <button
          class="answer"
          id={`${titleId}-answer-${entry.id}`}
          disabled={!entry.answer}
          aria-pressed={entry.id === selectedId}
          onclick={() => {
            selectedId = entry.id;
          }}
        >
          <Avatar name={entry.name} colorId={entry.color} isAi={entry.isAi} size="sm" />
          <span class="name">{entry.name}<small>{entry.isAi ? 'ИИ' : 'Игрок'}</small></span>
          <span class="result">
            {#if entry.answer}
              {formatPointsRu(entry.answer.roundScore)}
              <small>
                {entry.answer.distanceKm !== null
                  ? formatDistanceRu(entry.answer.distanceKm)
                  : 'Без ответа'}
              </small>
            {:else}
              <small>Данные раунда не сохранились</small>
            {/if}
          </span>
        </button>
      {/each}
      {#if selected?.isAi && selected.bot}
        {@const entry = { ...selected, ...selected.bot }}
        {@const activeRound = round.roundNumber}
        {#if selected.bot.recovered}
          <p class="muted">Журнал восстановлен из записей этой партии. Снимки не сохранились.</p>
        {/if}
        <BotCard
          {entry}
          roundNumber={activeRound}
          loadArchivedFrame={(url: string, signal: AbortSignal) =>
            fetchArchivedFrame(match.id, activeRound, url, profileToken, signal)}
          onClose={closeBotCard}
        />
      {:else}
        <div aria-live="polite">
          {#if selected}
            <div class="explanation">
              <h3>{selected.isAi ? `Объяснение · ${selected.name}` : selected.name}</h3>
              {#if selected.correctCountry !== undefined && selected.distanceKm !== null}
                <p class="muted">
                  {selected.correctCountry ? 'В нужной стране' : 'Вне нужной страны'}
                </p>
              {/if}
              {#if selected.isAi}
                {#if selected.lat === null && selected.distanceKm !== null}
                  <p class="muted">Отметка не сохранилась</p>
                {/if}
                {#if selected.usedDraft}<p class="muted">Черновик</p>{/if}
                <p>{selected.explanation || 'Объяснение не сохранилось.'}</p>
              {:else if selected.lat !== null && selected.lng !== null}
                <p class="muted">{selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}</p>
              {:else}
                <p class="muted">Без ответа</p>
              {/if}
            </div>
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
  small,
  .muted {
    color: var(--paper-dim);
    font-size: var(--text-xs);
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
  .answer:hover:enabled,
  .answer[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .answer:disabled {
    cursor: default;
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
