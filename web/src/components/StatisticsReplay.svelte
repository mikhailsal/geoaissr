<script lang="ts">
  import { tick } from 'svelte';
  import { archivedResults } from '../lib/match-results';
  import { formatRoundsRu } from '../i18n/format';
  import { getRegionLabelRu } from '$shared/regions';
  import FinalSummary from './FinalSummary.svelte';
  import FinalMatrix from './FinalMatrix.svelte';
  import { archiveScale } from '../lib/team-score-scale';
  import TeamScores from './TeamScores.svelte';
  import type { StatisticsMatchDetail } from '$shared/statistics';
  import { buildReplayStandings, orderReplayEntries } from '../lib/replay-standings';
  import { fetchArchivedFrame, formatMatchDate, formatStatsMode } from '../lib/statistics';
  import BotCard from './BotCard.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ReplayMap from './ReplayMap.svelte';
  import { RU } from '../i18n/ru';

  let {
    match,
    profileToken,
    initialRound = 1,
  }: {
    match: StatisticsMatchDetail;
    profileToken: string;
    initialRound?: number;
  } = $props();

  let roundNumber = $derived(initialRound);
  let selectedId = $state<string | null>(null);
  const fin = $derived(archivedResults(match));
  const roundNums = $derived(Array.from({ length: match.playedRounds }, (_, i) => i + 1));
  const round = $derived(
    fin.rounds.find((row) => row.roundNumber === roundNumber) ?? fin.rounds[0],
  );
  const standings = $derived(
    buildReplayStandings(
      fin.rounds,
      match.participants.map(({ id }) => id),
    ),
  );
  const roundStandings = $derived(round ? standings.get(round.roundNumber) : undefined);
  const pins = $derived(
    (round?.entries ?? []).flatMap((answer) => {
      const player = match.participants.find((p) => p.id === answer.id);
      return player ? [{ ...player, ...answer }] : [];
    }),
  );
  const incomplete = $derived(
    fin.rounds.length !== match.playedRounds ||
      fin.rounds.some((r) => !r.hasArchivedAnswers || r.missingScoreIds?.length),
  );
  let replay: HTMLElement;
  function showRound(next: number, botId?: string) {
    roundNumber = next;
    selectedId = botId ?? null;
    void tick().then(() => {
      const target = botId
        ? (document.getElementById(titleId + '-answer-' + botId) ?? replay)
        : replay;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    });
  }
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
      formatStatsMode(match),
      ...(match.countryBonus ? [RU.round.countryRule(match.countryBonus)] : []),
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

<section class="archive-summary" aria-label="Итоги матча">
  <div class="match-info">
    <strong>{formatMatchDate(match.endedAt)}</strong>
    <span
      >{formatStatsMode(match)} · {getRegionLabelRu(match.region)} · {formatRoundsRu(
        match.playedRounds,
      )}</span
    >
    <button
      type="button"
      class="btn"
      onclick={() => {
        showRound(round?.roundNumber ?? 1);
      }}
      disabled={!round}>К разбору</button
    >
  </div>
  <FinalSummary
    {fin}
    {roundNums}
    replayStandings={standings}
    appearance={match.winnerAvatar}
    archive
  />
  {#if match.humanVsAi.visible}
    <div class="teams panel">
      <TeamScores
        scope={match.countryBonus ? 'match' : 'archive'}
        maximum={archiveScale(match)}
        humans={match.humanVsAi.humansTotal}
        ai={match.humanVsAi.aiTotal}
      />
    </div>
  {/if}
  {#if incomplete}
    <p class="muted">
      В архиве сохранились не все ответы. Итоговые места и очки взяты из записи матча. Прочерк
      означает, что данных нет.
    </p>
  {/if}
  {#if fin.standings.length && fin.rounds.length}
    <FinalMatrix
      {fin}
      {roundNums}
      replayStandings={standings}
      growth={match.roundGrowth}
      onReplay={showRound}
      onInspect={(_button: HTMLButtonElement, n: number, id: string) => {
        showRound(n, id);
      }}
    />
  {/if}
</section>
<section bind:this={replay} tabindex="-1" class="panel replay" aria-labelledby={titleId}>
  <ReplayMap
    {titleId}
    {round}
    {subtitle}
    rounds={match.rounds}
    growth={match.roundGrowth}
    entries={pins}
    selectedEntryId={selectedId}
    onSelectRound={selectRound}
    onSelectEntry={(id: string) => {
      selectedId = id;
    }}
  />
  {#if round}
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
  .archive-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-4);
    margin-bottom: var(--sp-4);
  }
  .match-info {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2) var(--sp-4);
    color: var(--paper-dim);
  }
  .match-info strong {
    color: var(--paper);
  }
  .match-info button {
    margin-left: auto;
  }
  .teams {
    padding: var(--sp-3) var(--sp-4);
  }
  .replay {
    min-width: 0;
    overflow: hidden;
  }
  p {
    margin: var(--sp-1) 0 0;
  }
  .muted {
    color: var(--paper-dim);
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
