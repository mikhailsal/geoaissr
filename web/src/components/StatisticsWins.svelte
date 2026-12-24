<script lang="ts">
  import type { StatisticsOverview, WinTableRow } from '$shared/statistics';
  import { formatNumberRu, formatScorePercentRu } from '../i18n/format';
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
    { label: 'По персонажам', value: false },
    { label: 'По моделям', value: true },
  ];
  const rows = $derived.by(() => {
    if (!breakdown) return models;
    if (byModel) return withOthers ? breakdown.modelsWithOthers : models;
    return withOthers ? breakdown.charactersWithOthers : breakdown.characters;
  });
  const titleId = $props.id();
</script>

<section aria-labelledby={titleId}>
  <header>
    <h2 id={titleId}>Таблица побед</h2>
    <p>Ваши сохранённые партии за всё время.</p>
    {#if breakdown}
      <div class="controls">
        <SegmentedControl label="Группировка ИИ" options={groups} bind:value={byModel} />
        <label>
          <input type="checkbox" bind:checked={withOthers} aria-describedby={`${titleId}-filter`} />
          Только с другими людьми
        </label>
        <p id={`${titleId}-filter`}>
          Фильтр оставляет партии, где кроме вас играл хотя бы один человек. ИИ тоже идут в зачёт.
        </p>
      </div>
    {/if}
    {#if breakdown && !byModel}
      <p>Каждый бот учитывается отдельно, даже если у нескольких ботов одна модель.</p>
    {:else}
      <p>Если несколько ботов играли на одной модели ИИ, для неё это одна партия.</p>
    {/if}
    <p>
      Считаем завершённые партии с двумя и более участниками. Если первое место разделили, партия
      идёт в зачёт, но победу не получает никто. В режиме на выбывание учитываем только тех, кто
      начал матч с запасом HP. Фильтр и исключения на таблицу побед не влияют.
    </p>
  </header>
  {#if rows.length}
    <table class="panel" aria-labelledby={titleId}>
      <thead>
        <tr>
          <th scope="col">Участник</th>
          <th scope="col" aria-sort="descending">Победы</th>
          <th scope="col">Игры</th>
          <th scope="col">% побед</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row, index (index)}
          <tr>
            <th scope="row">
              <bdi>{row.name}</bdi>
              {#if row.isAi || row.isSelf}
                <span>{row.isAi ? 'ИИ' : 'Вы'}</span>
              {/if}
            </th>
            <td class="wins">{formatNumberRu(row.wins)}</td>
            <td>{formatNumberRu(row.games)}</td>
            <td>{formatScorePercentRu(row.wins, row.games)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="panel empty" role="status">
      {breakdown && withOthers
        ? 'Пока нет завершённых партий с другими людьми.'
        : 'Пока нет завершённых партий с соперниками.'}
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
