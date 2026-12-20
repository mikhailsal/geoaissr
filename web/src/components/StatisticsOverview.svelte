<script lang="ts">
  import { Flag, Route, Target, Trophy } from '@lucide/svelte';
  import ResultsFigure from './ResultsFigure.svelte';
  import StatisticsTrend, { type TrendRange } from './StatisticsTrend.svelte';
  import CountryName from './CountryName.svelte';
  import { MAX_ROUND_SCORE } from '$shared/score';
  import { getRegionLabelRu } from '$shared/regions';
  import { statisticsModeKey } from '$shared/statistics';
  import type { PinHighlight, StatisticsMetrics, StatisticsOverview } from '$shared/statistics';
  import { formatDistanceRu, formatNumberRu, formatRoundsRu } from '../i18n/format';
  import CountryStatistics from './CountryStatistics.svelte';
  import OpponentStatistics from './OpponentStatistics.svelte';
  import PinStatistics from './PinStatistics.svelte';
  import { formatStatsMode } from '../lib/statistics';

  let {
    overview,
    range,
    onOpen,
    onReplay,
  }: {
    overview: StatisticsOverview;
    range: TrendRange;
    onOpen: (id: string) => void;
    onReplay: (highlight: PinHighlight) => void;
  } = $props();
  const accuracy = $derived(overview.accuracy);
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
  <div class="portrait">
    <div class="figure">
      <ResultsFigure player={overview.selectedPlayer} appearance={overview.selectedAvatar} />
    </div>
    <div class="plate">
      <h2>{overview.selectedPlayer.name}</h2>
      <p class="sample">
        {overview.selectedPlayer.id === 'self' ? 'Все партии' : 'Совместные партии'}: {overview
          .selectedPlayer.games}
        · {formatRoundsRu(metrics.rounds)} · {#if overview.incompleteHistory}Ответов: {accuracy.answered}{:else}Без
          ответа: {metrics.rounds - accuracy.answered}{/if}
      </p>
    </div>
  </div>
  <dl class="metrics">
    <div>
      <dt><Target size={18} aria-hidden="true" />За точность</dt>
      <dd>
        {averageScore(accuracy.averageBaseScore)}
        <small>из {formatNumberRu(MAX_ROUND_SCORE)}</small>
        <small class="note">Среднее без бонусов</small>
      </dd>
    </div>
    <div>
      <dt><Route size={18} aria-hidden="true" />До цели</dt>
      <dd>
        {distance(accuracy.medianDistanceKm)}<small class="note"
          >Медиана · в среднем {distance(metrics.averageDistanceKm)}</small
        >
      </dd>
    </div>
    <div>
      <dt><Flag size={18} aria-hidden="true" />В нужной стране</dt>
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
      <dt><Trophy size={18} aria-hidden="true" />Очков за раунд</dt>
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

{#if overview.matches.length}
  <StatisticsTrend
    {range}
    total={overview.selectedPlayer.games}
    matches={overview.matches}
    countries={overview.countries}
    {onOpen}
  />
{/if}

{#if overview.pinChanges}
  <PinStatistics changes={overview.pinChanges} comparison={overview.pinComparison} {onReplay} />
{/if}

{#if overview.comparisons}
  <OpponentStatistics comparisons={overview.comparisons} players={overview.players} />
{/if}
<CountryStatistics countries={overview.countries} isSelf={overview.selectedPlayer.id === 'self'} />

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
        {#each modes as mode (statisticsModeKey(mode))}
          <tr>
            <th scope="row">
              {formatStatsMode(mode)}
              <small><CountryName name={getRegionLabelRu(mode.region)} /></small>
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
    margin-bottom: var(--sp-8);
    font-variant-numeric: tabular-nums;
  }
  .summary details,
  .growth-note {
    padding-inline: clamp(16px, 2vw, 27px);
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .portrait {
    border-radius: var(--radius-md) var(--radius-md) 0 0;
    background: var(--asphalt-700) url('../assets/rooms/coast.svg') center 40% / cover no-repeat;
    min-height: clamp(150px, 15vw, 200px);
    display: flex;
    align-items: end;
    padding: var(--sp-2) clamp(8px, 2vw, 28px) 0;
  }
  .figure {
    height: clamp(140px, 14vw, 194px);
    width: clamp(78px, 12vw, 156px);
    flex: none;
  }
  .plate {
    padding: var(--sp-3) var(--sp-4);
    margin-bottom: var(--sp-4);
    background: var(--asphalt-900);
    border-radius: var(--radius-md);
    overflow-wrap: anywhere;
  }
  .plate h2 {
    font-size: clamp(17px, 2vw, 26px);
  }
  .sample {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  dt {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }
  dt :global(svg) {
    color: var(--paint);
    flex: none;
  }
  @media (max-width: 520px) {
    .plate {
      padding: var(--sp-2);
    }
    dt {
      gap: var(--sp-1);
    }
    .sample {
      line-height: 1.3;
    }
  }
  .summary details {
    font-size: var(--text-base);
    border-top: 1px solid var(--line);
  }
  summary,
  .summary strong {
    color: var(--paper);
  }
  .metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    margin: var(--sp-6) 0;
  }
  .metrics div {
    overflow-wrap: anywhere;
    padding: var(--sp-1) clamp(16px, 2vw, 27px);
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
    font: 650 clamp(20px, 2vw, 28px) / 1.3 var(--font-display);
    overflow-wrap: anywhere;
  }
  small {
    display: block;
  }
  .block {
    padding: clamp(16px, 2vw, 24px);
    min-width: 0;
  }
  h2,
  p {
    margin: 0 0 var(--sp-2);
  }
  h2 {
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }
  .note {
    margin-block: var(--sp-2) var(--sp-3);
  }
  .growth-note {
    margin: 0 0 var(--sp-4);
  }
  summary {
    cursor: pointer;
    min-height: var(--control-h);
    align-content: center;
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
  @media (max-width: 760px), (min-width: 1000px) and (max-width: 1110px) {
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
  }
</style>
