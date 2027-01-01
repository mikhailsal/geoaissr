<script lang="ts">
  import { stats } from '../i18n/statistics';
  import { locale } from '../i18n/locale';

  import CountryName from './CountryName.svelte';
  import { ChevronRight } from '@lucide/svelte';
  import type { PinComparison, PinHighlight, PinStatistics } from '$shared/statistics';
  import { formatNumber, formatDistance, formatRounds, formatPoints } from '../i18n/format';

  let {
    changes,
    comparison,
    onReplay,
  }: {
    changes: PinStatistics;
    comparison?: PinComparison;
    onReplay: (highlight: PinHighlight) => void;
  } = $props();
  const number = new Intl.NumberFormat(locale, {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 1,
  });
  const net = $derived(BigInt(comparison?.totalChange ?? '0'));
  const total = $derived(
    Number.isSafeInteger(Number(net))
      ? `${net > 0n ? '+' : ''}${formatPoints(Number(net))}`
      : `${number.format(net)} ${stats.pts}`,
  );
  const gain = $derived(changes.pointsImproved);
  const count = $derived(changes.pointRounds);
  const distance = $derived(changes.averageDistanceChangeKm);
  const outcomes = $derived([
    { label: stats.finalBetter, value: gain },
    { label: stats.equalScore, value: comparison?.ties ?? 0 },
    { label: stats.firstBetter, value: comparison?.firstWins ?? 0 },
  ]);
</script>

{#snippet highlight(label: string, item: PinHighlight)}
  <button
    type="button"
    class="highlight"
    onclick={() => {
      onReplay(item);
    }}
  >
    <span
      >{label}<small><CountryName name={item.country} /> · {stats.round} {item.roundNumber}</small
      ></span
    >
    <strong>{number.format(item.pointsChange)}</strong>
    <ChevronRight size={18} aria-hidden="true" />
  </button>
{/snippet}

<section class="panel" aria-label={stats.pinMoves}>
  <h2>{stats.pinTitle}</h2>
  {#if distance === null}
    <p>
      {stats.noMoves}
    </p>
  {:else}
    {#if comparison && changes.averagePointsChange !== null}
      <p>{stats.pinNote}</p>
      <div class="verdict">
        <strong class:positive={net > 0n} class:negative={net < 0n}>
          {net > 0n ? stats.finalWins : net < 0n ? stats.firstWins : stats.tiedOverall}
        </strong>
        <span>{total} {stats.over} {formatRounds(count)}</span>
      </div>
      <div class="outcomes">
        {#each outcomes as { label, value } (label)}
          <div class="outcome">
            <span>{label}</span>
            <span class="track" aria-hidden="true"
              ><span style:width={`${(100 * value) / count}%`}></span></span
            >
            <strong>{formatNumber(value)}</strong>
          </div>
        {/each}
      </div>
      <p>
        {stats.improved}: <strong>{Math.round((100 * gain) / count)}%</strong> ({formatNumber(gain)}
        {stats.outOf}
        {formatNumber(count)})
      </p>
      <p>
        {stats.pinPoints}: <strong>{number.format(changes.averagePointsChange)}</strong>
        {stats.pinAverage}
      </p>
    {:else}
      <p>{stats.noPinScores}</p>
    {/if}
    <p>
      {#if Math.abs(distance) < 0.0005}
        {stats.sameDistance}
      {:else}
        {stats.finalDistance} <strong>{formatDistance(Math.abs(distance))}</strong>
        {distance < 0 ? stats.closer : stats.farther}
      {/if}
      ({formatRounds(changes.rounds)}).
    </p>
    {#if count > 0 && count < changes.rounds}
      <p>{stats.onlyDistance}</p>
    {/if}
    {#if comparison?.best || comparison?.worst}
      <div class="highlights" role="group" aria-label={stats.reviewRound}>
        {#if comparison.best}{@render highlight(stats.biggestGain, comparison.best)}{/if}
        {#if comparison.worst}{@render highlight(stats.biggestLoss, comparison.worst)}{/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  section {
    margin-block: var(--sp-8);
    padding: clamp(16px, 2vw, 24px);
    font-variant-numeric: tabular-nums;
  }
  h2 {
    margin: 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }
  .verdict,
  .highlights {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--sp-1) var(--sp-3);
    margin-top: var(--sp-3);
  }
  .verdict strong {
    font-size: var(--text-lg);
  }
  .positive {
    color: var(--ok);
  }
  .negative {
    color: var(--signal);
  }
  .outcomes {
    display: grid;
    gap: var(--sp-1);
    margin-block: var(--sp-3);
  }
  .outcome {
    display: grid;
    grid-template-columns: 9em minmax(0, 1fr) 4ch;
    align-items: center;
    gap: var(--sp-2);
    font-size: var(--text-xs);
  }
  .outcome strong {
    text-align: end;
  }
  .track,
  .track span {
    display: block;
    height: 8px;
    border-radius: var(--radius-sm);
    background: var(--asphalt-700);
  }
  .track span {
    background: var(--paper-dim);
  }
  .outcome:first-child .track span {
    background: var(--ok);
  }
  .outcome:last-child .track span {
    background: var(--signal);
  }
  p,
  small {
    display: block;
    margin: var(--sp-1) 0 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  p {
    font-size: var(--text-base);
  }
  p strong {
    color: var(--paper);
  }
  .highlight {
    flex: 1 1 18rem;
    display: flex;
    align-items: center;
    min-height: var(--control-h);
    padding: var(--sp-2) var(--sp-3);
    gap: var(--sp-2);
    text-align: start;
    cursor: pointer;
    background: var(--asphalt-700);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    color: var(--paper);
    overflow-wrap: anywhere;
  }
  .highlight:hover {
    border-color: var(--paper-dim);
  }
  .highlight strong {
    margin-inline-start: auto;
    white-space: nowrap;
  }
</style>
