<script lang="ts">
  import { tick } from 'svelte';
  import { archivedResults } from '../lib/match-results';
  import { formatRoundsRu } from '../i18n/format';
  import { getRegionLabelRu } from '$shared/regions';
  import FinalSummary from './FinalSummary.svelte';
  import FinalMatrix from './FinalMatrix.svelte';
  import { archiveScale } from '../lib/team-score-scale';
  import MatchScores from './MatchScores.svelte';
  import type { StatisticsMatchDetail } from '$shared/statistics';
  import { buildReplayStandings, orderReplayEntries } from '../lib/replay-standings';
  import {
    archiveRoundNumbers,
    fetchArchivedFrame,
    formatMatchDate,
    formatStatsMode,
    type StatisticsAccess,
  } from '../lib/statistics';
  import JournalReader from './JournalReader.svelte';
  import type { ReaderBot } from '../lib/journal-reader';
  import { ReplayInspection } from '../lib/replay-inspection.svelte';
  import ReplayAnswer from './ReplayAnswer.svelte';
  import ReplayMap from './ReplayMap.svelte';
  import { RU } from '../i18n/ru';

  let {
    match,
    access,
    initialRound = 1,
  }: {
    match: StatisticsMatchDetail;
    access: StatisticsAccess;
    initialRound?: number;
  } = $props();

  let roundNumber = $derived(initialRound);
  const titleId = $props.id();
  const inspection = new ReplayInspection(titleId);
  const fin = $derived(archivedResults(match));
  const roundNums = $derived(archiveRoundNumbers(match));
  const validCount = $derived(roundNums.length > 0 && roundNums.length === match.playedRounds);
  const round = $derived(
    fin.rounds.find((row) => row.roundNumber === roundNumber) ?? fin.rounds[0],
  );
  const standings = $derived(
    buildReplayStandings(
      fin.rounds,
      match.participants.map(({ id }) => id),
      fin,
    ),
  );
  const roundStandings = $derived(round ? standings.get(round.roundNumber) : undefined);
  type ArchiveRound = (typeof fin.rounds)[number];
  function answers(source: ArchiveRound | undefined) {
    return (source?.entries ?? []).flatMap((answer) => {
      const player = match.participants.find((p) => p.id === answer.id);
      return player ? [{ ...player, ...answer }] : [];
    });
  }
  const pins = $derived(answers(round));
  const inspectedRound = $derived(
    fin.rounds.find((r) => r.roundNumber === inspection.opening?.roundNumber),
  );
  const incomplete = $derived(
    !validCount ||
      fin.rounds.length !== match.playedRounds ||
      fin.rounds.some((r) => !r.hasArchivedAnswers || r.missingScoreIds?.length),
  );
  let replay: HTMLElement;
  function showRound(next: number) {
    selectRound(next);
    void tick().then(() => {
      replay.focus({ preventScroll: true });
      replay.scrollIntoView({ block: 'start' });
    });
  }
  const entries = $derived.by(() => {
    return match.participants.flatMap((player) => {
      const answer = pins.find((pin) => pin.id === player.id);
      const missing = !round?.hasArchivedAnswers || round.missingScoreIds?.includes(player.id);
      const seat = match.damage?.find(({ id }) => id === player.id);
      const absent = !answer && !missing;
      if (absent && !seat) return [];
      const outOfContest = match.damage !== undefined && !seat;
      return [{ ...player, answer, absent, outOfContest }];
    });
  });
  const orderedEntries = $derived(orderReplayEntries(entries, roundStandings));
  const bots = $derived(
    inspection
      .bots(answers(inspectedRound), fin.standings, orderedEntries)
      .map((answer): ReaderBot => {
        if (!answer.bot) return { kind: 'legacy', entry: answer };
        return {
          kind: 'ready',
          entry: { ...answer, ...answer.bot },
          recovered: answer.bot.recovered,
        };
      }),
  );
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
    inspection.changeRound();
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
  {#if validCount}
    <MatchScores
      scope={match.countryBonus ? 'match' : 'archive'}
      maximum={archiveScale(match)}
      standings={fin.standings}
      humanVsAi={match.humanVsAi}
    />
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
      onInspect={inspection.inspectCell}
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
    selectedEntryId={inspection.selectedId}
    onSelectRound={selectRound}
    onSelectEntry={(id: string) => {
      const pin = pins.find((item) => item.id === id);
      if (round && pin) inspection.selectEntry(round.roundNumber, pin, null);
    }}
  >
    {#if round}
      {#if !round.hasArchivedAnswers || round.missingScoreIds?.length}
        <p class="muted">В этой старой партии отметки игроков не сохранились.</p>
      {/if}
      {#each orderedEntries as entry (entry.id)}
        <ReplayAnswer
          id={inspection.answerId(entry.id)}
          player={entry}
          answer={entry.answer}
          absent={entry.absent}
          outOfContest={entry.outOfContest}
          standing={roundStandings?.get(entry.id)}
          selected={entry.id === inspection.selectedId}
          onclick={(button: HTMLButtonElement) => {
            if (round) inspection.selectEntry(round.roundNumber, entry, button);
          }}
        />
      {/each}
    {/if}
  </ReplayMap>
  {#if !round}
    <p class="empty">Раунды этой партии не сохранились.</p>
  {/if}
</section>
{#if inspection.opening && inspectedRound && bots.length}
  {@const activeRound = inspectedRound.roundNumber}
  <JournalReader
    {...inspection.opening}
    country={inspectedRound.countryNameRu}
    {bots}
    loadArchivedFrame={(url: string, signal: AbortSignal) =>
      fetchArchivedFrame(match.id, activeRound, url, access, signal)}
    onClose={inspection.close}
  />
{/if}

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
  .replay {
    container-type: inline-size;
    min-width: 0;
    overflow: hidden;
  }
  p {
    margin: var(--sp-1) 0 0;
  }
  .muted {
    color: var(--paper-dim);
  }
  .empty {
    padding: var(--sp-3) var(--sp-4);
  }
</style>
