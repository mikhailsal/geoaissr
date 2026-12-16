<script lang="ts">
  import type { RoundBlockView } from '$shared/round-pacing';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import type { Snippet } from 'svelte';
  import { formatDistanceRu, formatNumberRu } from '../i18n/format';
  import ReadyMark from './ReadyMark.svelte';
  import ReplayMap from './ReplayMap.svelte';

  let {
    block,
    growth,
    readyIds,
    footer,
  }: {
    block: RoundBlockView;
    growth: RoundGrowthSettings;
    readyIds: readonly string[];
    footer: Snippet;
  } = $props();
  let selectedRound = $state<number | null>(null);
  let selectedEntryId = $state<string | null>(null);
  const round = $derived(
    block.rounds.find((item) => item.roundNumber === selectedRound) ?? block.rounds.at(-1),
  );
  const titleId = $props.id();
  const showOverall = $derived(
    block.standings.some(({ overallRank }) => overallRank !== undefined),
  );

  function rankLabel(rank: number, previous: number | undefined): string {
    if (previous === undefined) return `${rank} (первый блок или новый участник)`;
    if (rank === previous) return `${rank} (без изменений)`;
    return `${previous} → ${rank}`;
  }
</script>

<main class="block-layout">
  <section class="panel summary">
    <h1 class="display-title">Итоги блока</h1>
    <p class="muted">Раунды {block.rounds[0]?.roundNumber}–{block.rounds.at(-1)?.roundNumber}</p>
    <div class="scroll">
      <table aria-label="Места и очки за блок">
        <thead>
          <tr>
            <th>Место в блоке</th><th>Участник</th><th>Очки за блок</th>
            {#if showOverall}<th>Место в партии</th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each block.standings as row (row.id)}
            <tr>
              <td>{row.blockRank}</td>
              <th scope="row"
                >{row.name}
                {#if readyIds.includes(row.id)}<ReadyMark />{/if}</th
              >
              <td>{formatNumberRu(row.blockScore)}</td>
              {#if showOverall}
                <td
                  >{row.overallRank === undefined
                    ? '—'
                    : rankLabel(row.overallRank, row.previousRank)}</td
                >
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {@render footer()}
  </section>
  <section class="panel replay" aria-labelledby={titleId}>
    <ReplayMap
      {titleId}
      title="Разбор блока"
      rounds={block.rounds}
      {round}
      {growth}
      entries={round?.entries ?? []}
      {selectedEntryId}
      onSelectRound={(number: number) => {
        selectedRound = number;
        selectedEntryId = null;
      }}
      onSelectEntry={(id: string | null) => {
        selectedEntryId = id;
      }}
    />
    {#if round}
      <div class="scroll">
        <table aria-label={`Результаты раунда ${round.roundNumber}`}>
          <thead>
            <tr
              ><th>Участник</th><th>Очки</th><th>Расстояние до ответа</th><th>Бонус за страну</th
              ></tr
            >
          </thead>
          <tbody>
            {#each round.entries as entry (entry.id)}
              <tr>
                <th scope="row">{entry.name}</th>
                <td>{formatNumberRu(entry.roundScore)}</td>
                <td>{entry.distanceKm === null ? '—' : formatDistanceRu(entry.distanceKm)}</td>
                <td
                  >{entry.countryBonusPoints
                    ? `+${formatNumberRu(entry.countryBonusPoints)}`
                    : '—'}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</main>

<style>
  .block-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    align-items: start;
    gap: var(--sp-3);
    padding: var(--sp-3);
  }
  .summary {
    display: grid;
    gap: var(--sp-3);
    padding: var(--sp-4);
  }
  .replay {
    overflow: hidden;
  }
  .scroll {
    overflow-x: auto;
  }
  h1,
  p {
    margin: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    border-bottom: 1px solid var(--line);
    padding: var(--sp-2);
    text-align: start;
  }
  @media (max-width: 800px) {
    .block-layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
