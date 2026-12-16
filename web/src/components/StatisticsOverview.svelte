<script lang="ts">
  import { getRegionLabelRu } from '$shared/regions';
  import type {
    CountryStatistics,
    StatisticsMetrics,
    StatisticsOverview,
  } from '$shared/statistics';
  import { formatDistanceRu, formatNumberRu, formatPointsRu, formatRoundsRu } from '../i18n/format';
  import PinStatistics from './PinStatistics.svelte';
  import { formatStatsMode } from '../lib/statistics';

  let { overview }: { overview: StatisticsOverview } = $props();
  const minimumRounds = 3;
  const qualified = $derived(
    overview.countries
      .filter((country) => country.rounds >= minimumRounds)
      .sort(
        (a, b) =>
          (b.averageScore ?? 0) - (a.averageScore ?? 0) || a.country.localeCompare(b.country, 'ru'),
      ),
  );
  const strong = $derived(qualified.slice(0, Math.min(3, Math.ceil(qualified.length / 2))));
  const weak = $derived(qualified.slice(strong.length).reverse().slice(0, 3));
  const best = $derived(strong[0]);
  const modes = $derived([...overview.modes].sort((a, b) => b.rounds - a.rounds));
  const metrics = $derived(overview.metrics);

  function averageScore(value: number | null): string {
    return value === null ? '—' : formatNumberRu(value);
  }

  function distance(value: number | null): string {
    return value === null ? '—' : formatDistanceRu(value);
  }

  function countryRate(value: StatisticsMetrics): string {
    return value.countryAttempts
      ? `${Math.round((100 * value.countryHits) / value.countryAttempts)}%`
      : '—';
  }
</script>

<dl class="metrics panel" aria-label="Сводка">
  <div>
    <dt>Партий</dt>
    <dd>{overview.selectedPlayer.games}</dd>
  </div>
  <div>
    <dt>Очков за раунд</dt>
    <dd>{averageScore(metrics.averageScore)}</dd>
  </div>
  <div>
    <dt>В нужной стране</dt>
    <dd>{countryRate(metrics)}</dd>
    {#if metrics.countryAttempts}
      <small>{metrics.countryHits} из {metrics.countryAttempts}</small>
    {/if}
  </div>
  <div>
    <dt>Средняя дистанция</dt>
    <dd>{distance(metrics.averageDistanceKm)}</dd>
  </div>
</dl>
{#if overview.roundGrowthExcluded}
  <p class="muted growth-note" data-testid="growth-excluded-note">
    Очки за раунд здесь посчитаны без роста очков к концу партии, чтобы раунды разных партий
    сравнивались честно. Итоги партий в «Прошлых играх» — с ростом.
  </p>
{/if}

{#if overview.pinChanges}
  <PinStatistics changes={overview.pinChanges} />
{/if}

{#snippet countryList(title: string, rows: CountryStatistics[])}
  <section class="panel block">
    <h3>{title}</h3>
    {#if rows.length}
      <ul>
        {#each rows as row (row.country)}
          <li>
            <span>{row.country}<small>{formatRoundsRu(row.rounds)}</small></span><strong
              >{averageScore(row.averageScore)}</strong
            >
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">Пока мало данных</p>
    {/if}
  </section>
{/snippet}

<section class="country-section">
  <h2>По странам</h2>
  {#if best && best.averageScore !== null}
    <p class="note">
      Лучший средний результат — {best.country}, {formatPointsRu(best.averageScore)} за раунд.
    </p>
  {/if}
  <div class="country-grid">
    {@render countryList('Сильные страны', strong)}
    {@render countryList('Над чем поработать', weak)}
  </div>
  <p class="muted">
    Места определяются по среднему числу очков{overview.roundGrowthExcluded ? ' без роста' : ''}.
    Для каждой страны нужно от {minimumRounds} раундов.
  </p>
  {#if overview.countries.length}
    <details class="panel block">
      <summary>Все страны ({overview.countries.length})</summary>
      <ul>
        {#each [...overview.countries].sort( (a, b) => a.country.localeCompare(b.country, 'ru') ) as row (row.country)}
          <li>
            <span>{row.country}<small>{formatRoundsRu(row.rounds)}</small></span><strong
              >{averageScore(row.averageScore)}</strong
            >
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<section class="block panel">
  <h2>По режимам</h2>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The table scrolls on narrow screens.) -->
  <div class="table-wrap" tabindex="0" role="region" aria-label="Результаты по режимам">
    <table>
      <thead>
        <tr>
          <th scope="col">Режим</th>
          <th scope="col">Раунды</th>
          <th scope="col">Очков за раунд</th>
          <th scope="col">В нужной стране</th>
          <th scope="col">Средняя дистанция</th>
        </tr>
      </thead>
      <tbody>
        {#each modes as mode (`${mode.map}:${mode.region}:${mode.moveEnabled}`)}
          <tr>
            <th scope="row">
              {formatStatsMode(mode.map, mode.moveEnabled)}
              <small>{getRegionLabelRu(mode.region)}</small>
            </th>
            <td>{mode.rounds}</td>
            <td>{averageScore(mode.averageScore)}</td>
            <td>{countryRate(mode)}</td>
            <td>{distance(mode.averageDistanceKm)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
    overflow: hidden;
  }
  .metrics div {
    padding: var(--sp-3) var(--sp-4);
    border-inline-start: 1px solid var(--line);
  }
  .metrics div:first-child {
    border-inline-start: 0;
  }
  dt,
  .muted,
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  dd {
    margin: var(--sp-1) 0 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  small {
    display: block;
  }
  .country-section {
    margin-block: var(--sp-6);
  }
  .country-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
  }
  .block {
    padding: var(--sp-4);
    min-width: 0;
  }
  h2,
  h3,
  p {
    margin: 0 0 var(--sp-2);
  }
  h2 {
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }
  h3 {
    font-size: var(--text-base);
  }
  .country-section > .muted {
    margin: var(--sp-2) 0;
  }
  .note {
    margin-block: var(--sp-2) var(--sp-3);
  }
  .growth-note {
    margin: var(--sp-2) 0 0;
  }
  .block > .muted {
    margin-bottom: 0;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    gap: var(--sp-2);
    justify-content: space-between;
    padding: var(--sp-2) 0;
    border-bottom: 1px solid var(--line);
  }
  li:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  summary {
    cursor: pointer;
    min-height: var(--control-h);
    align-content: center;
  }
  details {
    padding-block: 0;
  }
  details[open] {
    padding-bottom: var(--sp-3);
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: end;
    padding: var(--sp-2);
    border-bottom: 1px solid var(--line);
  }
  th:first-child {
    text-align: start;
  }
  td {
    white-space: nowrap;
  }
  thead th {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  tbody tr:last-child > * {
    border: 0;
  }
  @media (max-width: 640px) {
    .metrics {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .metrics div:nth-child(3) {
      border-inline-start: 0;
    }
    .metrics div:nth-child(n + 3) {
      border-top: 1px solid var(--line);
    }
    .country-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
