<script lang="ts">
  import { MAX_ROUND_SCORE } from '$shared/score';
  import { getRegionLabelRu } from '$shared/regions';
  import type {
    CountryStatistics,
    PinHighlight,
    StatisticsMetrics,
    StatisticsOverview,
  } from '$shared/statistics';
  import { formatDistanceRu, formatNumberRu, formatPointsRu, formatRoundsRu } from '../i18n/format';
  import PinStatistics from './PinStatistics.svelte';
  import { formatStatsMode } from '../lib/statistics';

  let {
    overview,
    onReplay,
  }: {
    overview: StatisticsOverview;
    onReplay: (highlight: PinHighlight) => void;
  } = $props();
  const accuracy = $derived(overview.accuracy);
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

<section class="panel summary" aria-label="Сводка">
  <p class="sample">
    {overview.selectedPlayer.id === 'self' ? 'Все партии' : 'Совместные партии'}: {overview
      .selectedPlayer.games}
    · {formatRoundsRu(metrics.rounds)} · {#if overview.incompleteHistory}Ответов: {accuracy.answered}{:else}Без
      ответа: {metrics.rounds - accuracy.answered}{/if}
  </p>
  <dl class="metrics">
    <div>
      <dt>За точность</dt>
      <dd>
        {averageScore(accuracy.averageBaseScore)}
        <small>из {formatNumberRu(MAX_ROUND_SCORE)}</small>
        <small class="note">Среднее без бонусов</small>
      </dd>
    </div>
    <div>
      <dt>До цели</dt>
      <dd>
        {distance(accuracy.medianDistanceKm)}<small class="note"
          >Медиана · в среднем {distance(metrics.averageDistanceKm)}</small
        >
      </dd>
    </div>
    <div>
      <dt>В нужной стране</dt>
      <dd>
        {countryRate(metrics)}
        <small class="note"
          >{metrics.countryAttempts
            ? `${metrics.countryHits} из ${metrics.countryAttempts}`
            : 'Нет данных'}</small
        >
      </dd>
    </div>
    <div>
      <dt>Очков за раунд</dt>
      <dd>
        {averageScore(metrics.averageScore)}<small class="note">С учётом бонусов и пропусков</small>
      </dd>
    </div>
  </dl>
  {#if overview.incompleteHistory || accuracy.scored < accuracy.answered || accuracy.distances < accuracy.answered}
    <p class="muted growth-note">
      В архиве есть неполные данные. {#if overview.incompleteHistory}Если не все раунды сохранились,
        берём длину партии. Точное число пропусков неизвестно.{/if} Ответов для оценки точности: {accuracy.scored}
      из {accuracy.answered}, для медианы: {accuracy.distances} из {accuracy.answered}.
    </p>
  {/if}
  {#if overview.roundGrowthExcluded}
    <p class="muted growth-note" data-testid="growth-excluded-note">
      Средние — без роста очков там, где известна надбавка. В «Прошлых играх» — фактический счёт.
    </p>
  {/if}
  <details>
    <summary>Как считаются результаты</summary>
    <p>
      <strong>За точность</strong> — средние очки за расстояние по шкале региона. Чем меньше регион,
      тем дороже тот же промах. Без пропусков, бонусов и роста. Учтено ответов: {accuracy.scored} из {accuracy.answered}.
    </p>
    <p>
      <strong>Медиана</strong> делит промахи пополам: половина не дальше этой отметки. Один очень
      далёкий ответ меньше влияет на неё, чем на среднее. Сохранено расстояний: {accuracy.distances} из
      {accuracy.answered}.
    </p>
    <p>
      <strong>В нужной стране</strong> — доля попаданий среди ответов, для которых известен результат
      проверки страны.
    </p>
    <p>
      <strong>Очков за раунд</strong> — среднее по раундам, а не по партиям. Бонус за страну учитывается,
      если он действовал. Пропуск даёт ноль. Так же считаются очки по странам и режимам.
    </p>
  </details>
</section>

{#if overview.pinChanges}
  <PinStatistics changes={overview.pinChanges} comparison={overview.pinComparison} {onReplay} />
{/if}

{#snippet countryList(title: string, rows: CountryStatistics[])}
  <section class="panel block">
    <h3>{title}</h3>
    <ul>
      {#each rows as row (row.country)}
        <li>
          <span>{row.country}<small>{formatRoundsRu(row.rounds)}</small></span><strong
            >{averageScore(row.averageScore)}</strong
          >
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

<section class="country-section">
  <h2>По странам</h2>
  {#if best && best.averageScore !== null}
    <p class="note">
      Лучший средний результат — {best.country}, {formatPointsRu(best.averageScore)} за раунд.
    </p>
  {/if}
  {#if strong.length}
    <div class="country-grid">
      {@render countryList('Сильные страны', strong)}
      {#if weak.length}{@render countryList('Над чем поработать', weak)}{/if}
    </div>
  {/if}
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
  .summary {
    margin-bottom: var(--sp-4);
    font-variant-numeric: tabular-nums;
  }
  .sample,
  .summary details,
  .growth-note {
    padding-inline: var(--sp-4);
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .sample {
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    margin: 0;
    padding-block: var(--sp-2);
    background: var(--asphalt-700);
  }
  .summary details {
    font-size: var(--text-sm);
    border-top: 1px solid var(--line);
  }
  summary,
  .summary strong {
    color: var(--paper);
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: 0;
  }
  .metrics div {
    overflow-wrap: anywhere;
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
  dd small {
    display: inline;
    font-family: var(--font-ui);
    font-weight: 400;
  }
  dd .note {
    display: block;
    line-height: 1.35;
    margin-top: var(--sp-1);
  }
  dd {
    margin: var(--sp-1) 0 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  small {
    display: block;
  }
  .country-grid > :only-child {
    grid-column: 1 / -1;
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
    margin: 0 0 var(--sp-3);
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
  details.block {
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
  @media (max-width: 760px) {
    .metrics div {
      padding: var(--sp-3);
    }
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
