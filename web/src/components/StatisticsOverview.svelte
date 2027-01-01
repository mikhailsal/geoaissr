<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { Flag, Route, Target, Trophy } from '@lucide/svelte';
  import ResultsFigure from './ResultsFigure.svelte';
  import StatisticsTrend from './StatisticsTrend.svelte';
  import CountryName from './CountryName.svelte';
  import { MAX_ROUND_SCORE } from '$shared/score';
  import { getRegionLabel } from '$shared/regions';
  import { statisticsModeKey } from '$shared/statistics';
  import type { PinHighlight, StatisticsMetrics, StatisticsOverview } from '$shared/statistics';
  import { formatDistance, formatNumber, formatRounds } from '../i18n/format';
  import CountryStatistics from './CountryStatistics.svelte';
  import OpponentStatistics from './OpponentStatistics.svelte';
  import PinStatistics from './PinStatistics.svelte';
  import { formatStatsMode, type TrendRange } from '../lib/statistics';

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
    return value === null ? '—' : formatNumber(value);
  }

  function distance(value: number | null): string {
    return value === null ? '—' : formatDistance(value);
  }

  function countryRate(value: StatisticsMetrics): string {
    return value.countryAttempts
      ? `${Math.round((100 * value.countryHits) / value.countryAttempts)}%`
      : '—';
  }
</script>

<section class="panel summary" aria-label={stats.summary}>
  <div class="portrait">
    <div class="figure">
      <ResultsFigure player={overview.selectedPlayer} appearance={overview.selectedAvatar} />
    </div>
    <div class="plate">
      <h2>{overview.selectedPlayer.name}</h2>
      <p class="sample">
        {overview.selectedPlayer.id === 'self' ? stats.allGames : stats.sharedGames}: {formatNumber(
          overview.selectedPlayer.games,
        )}
        · {formatRounds(metrics.rounds)} · {#if overview.incompleteHistory}{stats.answered}: {formatNumber(
            accuracy.answered,
          )}{:else}{stats.skipped}: {formatNumber(metrics.rounds - accuracy.answered)}{/if}
      </p>
    </div>
  </div>
  <dl class="metrics">
    <div>
      <dt><Target size={18} aria-hidden="true" />{stats.accuracy}</dt>
      <dd>
        {averageScore(accuracy.averageBaseScore)}
        <small>{stats.outOf} {formatNumber(MAX_ROUND_SCORE)}</small>
        <small class="note">{stats.withoutBonuses}</small>
      </dd>
    </div>
    <div>
      <dt><Route size={18} aria-hidden="true" />{stats.toTarget}</dt>
      <dd>
        {distance(accuracy.medianDistanceKm)}<small class="note"
          >{stats.medianAverage} {distance(metrics.averageDistanceKm)}</small
        >
      </dd>
    </div>
    <div>
      <dt><Flag size={18} aria-hidden="true" />{stats.correct}</dt>
      <dd>
        {countryRate(metrics)}
        <small class="note"
          >{metrics.countryAttempts
            ? `${formatNumber(metrics.countryHits)} ${stats.outOf} ${formatNumber(metrics.countryAttempts)}`
            : stats.noData}</small
        >
      </dd>
    </div>
    <div>
      <dt><Trophy size={18} aria-hidden="true" />{stats.pointsPerRound}</dt>
      <dd>
        {averageScore(metrics.averageScore)}<small class="note">{stats.withBonuses}</small>
      </dd>
    </div>
  </dl>
  {#if overview.incompleteHistory || accuracy.scored < accuracy.answered || accuracy.distances < accuracy.answered}
    <p class="muted growth-note">
      {stats.incomplete}
      {#if overview.incompleteHistory}{stats.incompleteDetail}{/if}
      {stats.accuracySample}: {formatNumber(accuracy.scored)}
      {stats.outOf}
      {formatNumber(accuracy.answered)}, {stats.medianSample}: {formatNumber(accuracy.distances)}
      {stats.outOf}
      {formatNumber(accuracy.answered)}.
    </p>
  {/if}
  {#if overview.roundGrowthExcluded}
    <p class="muted growth-note" data-testid="growth-excluded-note">
      {stats.growthNote}
    </p>
  {/if}
  <details>
    <summary>{stats.scoring}</summary>
    <p>
      <strong>{stats.accuracy}</strong>
      {stats.accuracyNote}
      {formatNumber(accuracy.scored)}
      {stats.outOf}
      {formatNumber(accuracy.answered)}.
    </p>
    <p>
      <strong>{stats.median}</strong>
      {stats.medianNote}
      {formatNumber(accuracy.distances)}
      {stats.outOf}
      {formatNumber(accuracy.answered)}.
    </p>
    <p>
      <strong>{stats.correct}</strong>
      {stats.countryNote}
    </p>
    <p>
      <strong>{stats.pointsPerRound}</strong>
      {stats.pointsNote}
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
  <h2>{stats.byMode}</h2>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (The table scrolls on narrow screens.) -->
  <div class="table-wrap" tabindex="0" role="region" aria-label={stats.modeResults}>
    <table>
      <thead>
        <tr>
          <th scope="col">{stats.mode}</th>
          <th scope="col">{stats.rounds}</th>
          <th scope="col">{stats.pointsPerRound}</th>
          <th scope="col">{stats.correct}</th>
          <th scope="col">{stats.avgDistance}</th>
        </tr>
      </thead>
      <tbody>
        {#each modes as mode (statisticsModeKey(mode))}
          <tr>
            <th scope="row">
              {formatStatsMode(mode)}
              <small><CountryName name={getRegionLabel(mode.region)} /></small>
            </th>
            <td>{formatNumber(mode.rounds)}</td>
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
