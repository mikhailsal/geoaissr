<script lang="ts">
  import type { DamageStanding } from '$shared/match-goals';
  import { DEFAULT_STARTING_HEALTH } from '$shared/storage-schemas';
  import { formatNumberRu } from '../i18n/format';
  import HealthBar from './HealthBar.svelte';

  let {
    seat,
    maximum = DEFAULT_STARTING_HEALTH,
    animated = false,
    total,
  }: {
    seat?: DamageStanding;
    maximum?: number;
    animated?: boolean;
    total?: number;
  } = $props();
</script>

<div class="damage-result" data-testid="damage-result">
  {#if seat}
    <HealthBar health={seat.health} {maximum} damage={seat.damage} {animated} />
    <div class="numbers">
      <span>{formatNumberRu(seat.health)} HP</span>
      {#if seat.damage}
        <b class:animated>−{formatNumberRu(seat.damage)} HP</b>
      {/if}
    </div>
    {#if seat.eliminatedRound}
      <span class="out">{seat.forfeitedRound ? 'Выход' : 'Нокаут'} · Р{seat.eliminatedRound}</span>
      {#if total !== undefined && total !== seat.score}
        <span>До выбытия: {formatNumberRu(seat.score)}</span>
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
  b,
  .out {
    color: var(--signal);
  }
  @media (prefers-reduced-motion: no-preference) {
    b.animated {
      animation: hit 520ms ease-out;
    }
    @keyframes hit {
      from {
        transform: translateY(-4px);
        color: var(--paper);
      }
    }
  }
</style>
