<script lang="ts">
  import { locale } from '../i18n/locale';
  import { stats } from '../i18n/statistics';

  import type { StatisticsOverview, WinTableRow } from '$shared/statistics';
  import { formatNumber, formatScorePercent } from '../i18n/format';
  import SegmentedControl from './SegmentedControl.svelte';

  let {
    models,
    breakdown,
    byModel = $bindable(),
    withOthers = $bindable(),
  }: {
    models: WinTableRow[];
    breakdown: StatisticsOverview['winBreakdown'];
    byModel: boolean;
    withOthers: boolean;
  } = $props();

  const groups = [
    { label: stats.byCharacter, value: false },
    { label: stats.byModel, value: true },
  ];
  const selectedRows = $derived.by(() => {
    if (!breakdown) return models;
    if (byModel) return withOthers ? breakdown.modelsWithOthers : models;
    return withOthers ? breakdown.charactersWithOthers : breakdown.characters;
  });
  const rows = $derived(
    [...selectedRows].sort(
      (a, b) =>
        b.wins - a.wins ||
        b.wins / b.games - a.wins / a.games ||
        a.name.localeCompare(b.name, locale),
    ),
  );
  const titleId = $props.id();
</script>

<section aria-labelledby={titleId}>
  <header>
    <h2 id={titleId}>{stats.winsTable}</h2>
    <p>{stats.allTime}</p>
    {#if breakdown}
      <div class="controls">
        <SegmentedControl label={stats.groupAI} options={groups} bind:value={byModel} />
        <label>
          <input type="checkbox" bind:checked={withOthers} aria-describedby={`${titleId}-filter`} />
          {stats.withOthers}
        </label>
        <p id={`${titleId}-filter`}>
          {stats.othersNote}
        </p>
      </div>
    {/if}
    {#if breakdown && !byModel}
      <p>{stats.characterNote}</p>
    {:else}
      <p>{stats.modelNote}</p>
    {/if}
    <p>
      {stats.winsNote}
    </p>
  </header>
  {#if rows.length}
    <table class="panel" aria-labelledby={titleId}>
      <thead>
        <tr>
          <th scope="col">{stats.participant}</th>
          <th scope="col" aria-sort="descending">{stats.wins}</th>
          <th scope="col">{stats.games}</th>
          <th scope="col">{stats.winRate}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row, index (index)}
          <tr>
            <th scope="row">
              <bdi>{row.name}</bdi>
              {#if row.isAi || row.isSelf}
                <span>{row.isAi ? stats.ai : stats.you}</span>
              {/if}
            </th>
            <td class="wins">{formatNumber(row.wins)}</td>
            <td>{formatNumber(row.games)}</td>
            <td>{formatScorePercent(row.wins, row.games)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="panel empty" role="status">
      {breakdown && withOthers ? stats.noHumanWins : stats.noWins}
    </p>
  {/if}
</section>

<style>
  section {
    display: grid;
    grid-template-columns: clamp(244px, 21vw, 320px) minmax(0, 1fr);
    align-items: start;
    gap: clamp(16px, 2vw, 32px);
  }
  h2 {
    font: 650 var(--text-lg)/1.3 var(--font-display);
    margin: 0;
  }
  p {
    margin: var(--sp-4) 0 0;
    color: var(--paper-dim);
    line-height: 1.45;
  }
  header > p:first-of-type {
    color: var(--paper);
  }
  .controls {
    margin-top: var(--sp-3);
  }
  .controls :global(.segmented) {
    width: fit-content;
    max-width: 100%;
  }
  .controls :global(.segmented > button) {
    flex: auto;
  }
  label {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: var(--control-h);
    font-weight: 600;
  }
  input {
    width: 1rem;
    height: 1rem;
    min-height: 0;
    margin: 0;
    accent-color: var(--paint);
  }
  .controls p {
    margin: 0;
    font-size: var(--text-xs);
  }
  .empty {
    margin: 0;
    padding: var(--sp-6);
    text-align: center;
  }
  table {
    width: 100%;
    border-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    text-align: right;
    padding: var(--sp-4) var(--sp-6);
  }
  th {
    font-weight: 600;
  }
  th:first-child {
    width: 52%;
    text-align: left;
    overflow-wrap: anywhere;
  }
  thead th {
    position: sticky;
    top: 0;
    background: var(--asphalt-700);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    white-space: nowrap;
  }
  thead th:first-child {
    border-top-left-radius: var(--radius-md);
  }
  thead th:last-child {
    border-top-right-radius: var(--radius-md);
  }
  tbody :is(th, td) {
    border-top: 1px solid var(--line);
  }
  tbody tr:hover {
    background: var(--asphalt-700);
  }
  .wins {
    font: 650 var(--text-lg)/1.2 var(--font-display);
  }
  span {
    display: inline-block;
    white-space: nowrap;
    padding: 0 var(--sp-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  @media (max-width: 999px) {
    section {
      grid-template-columns: minmax(0, 1fr);
    }
    p {
      font-size: var(--text-xs);
      margin-top: var(--sp-2);
    }
    th,
    td {
      padding: var(--sp-3) var(--sp-1);
    }
    .wins {
      font-size: 1rem;
    }
  }
</style>
