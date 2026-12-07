<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { tick } from 'svelte';
  import type { StatisticsMatchDetail } from '$shared/statistics';
  import { buildStreetViewUrl } from '../lib/maps-loader';
  import { buildReplayStandings, orderReplayEntries } from '../lib/replay-standings';
  import {
    archivedCountryBonusPoints,
    fetchArchivedFrame,
    formatMatchDate,
    formatStatsMode,
  } from '../lib/statistics';
  import BotCard from './BotCard.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ResultsMap from './ResultsMap.svelte';
  import RoundGrowthTag from './RoundGrowthTag.svelte';
  import { RU } from '../i18n/ru';

  let {
    match,
    profileToken,
  }: {
    match: StatisticsMatchDetail;
    profileToken: string;
  } = $props();

  let roundNumber = $state(1);
  let selectedId = $state<string | null>(null);
  const round = $derived(
    match.rounds.find((row) => row.roundNumber === roundNumber) ?? match.rounds[0],
  );
  const standings = $derived(
    buildReplayStandings(
      match.rounds.map(({ answers, roundNumber, hasArchivedAnswers, missingScoreIds }) => ({
        roundNumber,
        hasArchivedAnswers,
        missingScoreIds,
        entries: answers,
      })),
      match.participants.map(({ id }) => id),
    ),
  );
  const roundStandings = $derived(round ? standings.get(round.roundNumber) : undefined);
  const answers = $derived(round?.answers ?? []);
  const pins = $derived(
    answers.flatMap((answer) => {
      const player = match.participants.find((row) => row.id === answer.id);
      if (!player) return [];
      return [
        {
          ...player,
          ...answer,
          countryBonusPoints: archivedCountryBonusPoints(answer, player.isAi, match.region),
        },
      ];
    }),
  );
  const entries = $derived.by(() => {
    return match.participants.flatMap((player) => {
      const answer = pins.find((pin) => pin.id === player.id);
      return answer || !round?.hasArchivedAnswers || round.missingScoreIds?.includes(player.id)
        ? [{ ...player, answer }]
        : [];
    });
  });
  const orderedEntries = $derived(orderReplayEntries(entries, roundStandings));
  const selected = $derived(pins.find((entry) => entry.id === selectedId));
  const titleId = $props.id();
  const subtitle = $derived(
    [
      formatMatchDate(match.endedAt),
      formatStatsMode(match.map, match.moveEnabled),
      ...(match.roundGrowth ? [RU.round.growthRule(match.roundGrowth)] : []),
    ].join(' · '),
  );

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
    <p>{subtitle}</p>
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
      <span>
        <strong>{round.countryNameRu}</strong>
        <RoundGrowthTag roundNumber={round.roundNumber} settings={match.roundGrowth} />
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
      <ResultsMap
        offline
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
      />
    </div>
    <div class="answers">
      <h3 class="score-heading">Счёт после раунда</h3>
      {#if !round.hasArchivedAnswers || round.missingScoreIds?.length}
        <p class="muted">В этой старой партии отметки игроков не сохранились.</p>
      {/if}
      {#each orderedEntries as entry (entry.id)}
        <ReplayAnswer
          id={`${titleId}-answer-${entry.id}`}
          player={entry}
          answer={entry.answer}
          standing={roundStandings?.get(entry.id)}
          selected={entry.id === selectedId}
          onclick={() => {
            selectedId = entry.id;
          }}
        />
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
      {/if}
      <div aria-live="polite">
        {#if selected?.isAi && !selected.bot}
          <div class="explanation">
            <h3>Объяснение · {selected.name}</h3>
            {#if selected.lat === null && selected.distanceKm !== null}
              <p class="muted">Отметка не сохранилась</p>
            {/if}
            {#if selected.usedDraft}<p class="muted">Черновик</p>{/if}
            <p>{selected.explanation || 'Объяснение не сохранилось.'}</p>
          </div>
        {/if}
      </div>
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
  .heading p {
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
  .score-heading {
    margin: 0 var(--sp-2) var(--sp-1);
    font-size: var(--text-xs);
    color: var(--paper-dim);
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
