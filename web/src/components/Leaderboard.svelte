<script lang="ts">
  import { resultText } from '../i18n/results';

  import { ghostName } from '../lib/ghost';
  import type { ResultStanding } from '../lib/match-results';
  import type { ReplayStandings } from '../lib/replay-standings';
  import { flip } from 'svelte/animate';
  import { prefersReducedMotion } from '../lib/keys';
  import { formatPoints } from '../i18n/format';
  let {
    standings,
    rounds,
    places,
  }: {
    standings: ResultStanding[];
    rounds: number[];
    places: ReplayStandings;
  } = $props();
  let selected = $state<string | null>(null);
  const tracks = $derived(
    standings.map((player) => ({
      player,
      ranks: rounds.map((r) => places.get(r)?.get(player.id)?.rank ?? null),
    })),
  );
  const flipDuration = $derived(prefersReducedMotion() ? 0 : 250);
  const step = $derived(standings.length > 8 ? 48 : 64);
  let width = $state(330);
  const labelStep = $derived(
    Math.max(1, Math.ceil((34 * (rounds.length - 1)) / Math.max(1, width - 58))),
  );
  const height = $derived(Math.max(124, standings.length * step));
  function x(index: number) {
    return rounds.length === 1 ? width / 2 : 38 + (index * (width - 58)) / (rounds.length - 1);
  }
  function y(rank: number) {
    return standings.length === 1
      ? height / 2
      : step / 2 + ((rank - 1) * (height - step)) / (standings.length - 1);
  }
</script>

<section class="panel race" aria-label={resultText.ranks}>
  <h2>{resultText.rankHistory}</h2>
  <div class="body">
    <div class="plot" bind:clientWidth={width} role="region" aria-label={resultText.chart}>
      <svg
        viewBox={`0 0 ${width} ${height + 30}`}
        preserveAspectRatio="none"
        style:height={`${height + 30}px`}
        aria-hidden="true"
      >
        {#each standings as player, i (player.id)}
          <line class="guide" x1="29" x2={width - 8} y1={y(i + 1)} y2={y(i + 1)} />
        {/each}
        {#each tracks as track (track.player.id)}
          <g
            style:--line-color={`var(--${track.player.color})`}
            class:dim={selected !== null && selected !== track.player.id}
          >
            {#each track.ranks as rank, i (i)}
              {@const prev = track.ranks[i - 1]}
              {#if rank !== null}
                {#if prev != null}
                  <line x1={x(i - 1)} x2={x(i)} y1={y(prev)} y2={y(rank)} />
                {/if}
              {/if}
            {/each}
          </g>
        {/each}
      </svg>
      <div class="overlay">
        {#each standings as player, i (player.id)}
          <span class="place" style:top={`${y(i + 1)}px`}>{i + 1}</span>
        {/each}
        {#each rounds as rn, i (rn)}
          {#if i === rounds.length - 1 || (i % labelStep === 0 && rounds.length - 1 - i >= labelStep)}
            <span class="round" style:left={`${x(i)}px`}>{resultText.shortRound}{rn}</span>
          {/if}
        {/each}
        {#each tracks as { player, ranks } (player.id)}
          {#each ranks as rank, i (i)}
            {#if rank !== null}
              <span
                class="dot"
                class:dim={selected !== null && selected !== player.id}
                style:--line-color={`var(--${player.color})`}
                style:left={`${x(i)}px`}
                style:top={`${y(rank)}px`}
                title={resultText.chartPoint(ghostName(player), rounds[i] ?? i + 1, rank)}
              ></span>
            {/if}
          {/each}
        {/each}
      </div>
    </div>
    <div
      class="podium-grid"
      style:--step={`${step}px`}
      role="group"
      aria-label={resultText.highlight}
    >
      {#each standings as row (row.id)}
        <button
          type="button"
          animate:flip={{ duration: flipDuration }}
          aria-pressed={selected === row.id}
          style:--line-color={`var(--${row.color})`}
          onclick={() => {
            selected = selected === row.id ? null : row.id;
          }}
        >
          {ghostName(row)}<span class="sr-only">
            · {resultText.rank} {row.rank}, {formatPoints(row.totalScore)}</span
          >
        </button>
      {/each}
    </div>
  </div>
</section>

<style>
  .race {
    padding: var(--sp-6);
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: var(--sp-3);
  }
  h2 {
    margin: 0;
    font: 650 var(--text-lg)/1.35 var(--font-display);
    letter-spacing: -0.035em;
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(120px, 25%);
    gap: var(--sp-4);
    align-items: center;
  }
  .plot {
    position: relative;
    min-width: 0;
    container-type: inline-size;
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  svg {
    display: block;
    width: 100%;
  }
  line {
    stroke: color-mix(in srgb, var(--line-color) 76%, var(--paper));
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
  }
  .guide {
    stroke: var(--line);
    stroke-width: 1;
    stroke-dasharray: 4 4;
  }
  .overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .place,
  .round,
  .dot {
    position: absolute;
    transform: translate(-50%, -50%);
  }
  .place {
    left: 12px;
  }
  .round {
    bottom: 0;
    white-space: nowrap;
  }
  .dot {
    width: clamp(8px, 3.5cqi, 14px);
    aspect-ratio: 1;
    background: color-mix(in srgb, var(--line-color) 76%, var(--paper));
    border-radius: 50%;
    border: 2px solid var(--asphalt-800);
    pointer-events: auto;
    z-index: 1;
  }
  .dim {
    opacity: 0.15;
    pointer-events: none;
    z-index: 0;
  }
  .podium-grid {
    display: grid;
    grid-auto-rows: minmax(var(--step), auto);
    align-items: center;
    padding-bottom: 30px;
  }
  button {
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    padding: var(--sp-2);
    min-height: var(--control-h);
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    font-size: var(--text-base);
    font-weight: 650;
    text-align: left;
    overflow-wrap: anywhere;
  }
  button::before {
    content: '';
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--line-color) 76%, var(--paper));
  }
  button:hover,
  button[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  button[aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  @media (max-width: 850px) {
    .body {
      grid-template-columns: minmax(0, 1fr);
    }
    .podium-grid {
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
      grid-auto-rows: auto;
      gap: var(--sp-1);
      padding: 0;
    }
    .race {
      padding: var(--sp-3);
    }
  }
</style>
