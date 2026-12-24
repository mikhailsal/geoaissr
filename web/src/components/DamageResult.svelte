<script lang="ts">
  import { onMount } from 'svelte';
  import { quadInOut } from 'svelte/easing';
  import { prefersReducedMotion, Tween } from 'svelte/motion';
  import type { DamageSeat } from '$shared/protocol';
  import { DEFAULT_STARTING_HEALTH } from '$shared/storage-schemas';
  import { formatNumberRu } from '../i18n/format';
  import HealthBar from './HealthBar.svelte';

  let {
    seat,
    maximum = DEFAULT_STARTING_HEALTH,
    animated = false,
    total,
    contestScore,
  }: {
    seat?: DamageSeat;
    maximum?: number;
    animated?: boolean;
    total?: number;
    contestScore?: number;
  } = $props();

  // One clock for the digits and fill. Ready-state updates must not replay a hit.
  const duration = 480;
  const drain = new Tween(0, { easing: quadInOut });
  const hit = $derived(animated && (seat?.damage ?? 0) > 0 && !prefersReducedMotion.current);
  const progress = $derived(hit ? drain.current : 1);

  onMount(() => {
    void drain.set(1, { duration: hit ? duration : 0 });
  });
</script>

<div class="damage-result" data-testid="damage-result" style:--hit-duration="{duration}ms">
  {#if seat}
    <HealthBar health={seat.health} {maximum} damage={seat.damage} {animated} {progress} />
    <div class="numbers">
      <span
        class="hp"
        data-start={hit ? `${formatNumberRu(seat.health + seat.damage)} HP` : undefined}
      >
        <span>{formatNumberRu(seat.health + Math.ceil(seat.damage * (1 - progress)))} HP</span>
      </span>
      {#if seat.damage}
        <b class:animated>−{formatNumberRu(seat.damage)} HP</b>
      {/if}
    </div>
    {#if seat.eliminatedRound}
      <span class="out" class:knockout={hit && !seat.forfeitedRound}
        >{seat.forfeitedRound ? 'Выход' : 'Нокаут'} · Р{seat.eliminatedRound}</span
      >
      {#if total !== undefined && contestScore !== undefined && total !== contestScore}
        <span>До выбытия: {formatNumberRu(contestScore)}</span>
      {/if}
    {/if}
  {:else}
    <span>Вне зачёта</span>
  {/if}
</div>

<style>
  .damage-result {
    display: grid;
    gap: 2px;
    margin-top: var(--sp-1);
    text-align: left;
    font: 550 var(--text-xs)/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--paper-dim);
  }
  .numbers {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--sp-1);
    justify-content: space-between;
    white-space: nowrap;
    color: var(--paper);
  }
  /* Reserve the starting digits so crossing a thousands boundary cannot rewrap the row. */
  .hp {
    display: grid;
  }
  .hp::before,
  .hp > span {
    grid-area: 1 / 1;
  }
  .hp::before {
    content: attr(data-start);
    visibility: hidden;
  }
  b,
  .out {
    color: var(--signal);
  }
  @media (prefers-reduced-motion: no-preference) {
    b.animated {
      animation: hit 520ms ease-out;
    }
    .knockout {
      transform-origin: left;
      animation: impact var(--dur-panel) var(--ease) var(--hit-duration);
    }
    @keyframes impact {
      from {
        transform: scale(1.06);
        color: var(--paper);
      }
    }
    @keyframes hit {
      from {
        transform: translateY(-4px);
        color: var(--paper);
      }
    }
  }
</style>
