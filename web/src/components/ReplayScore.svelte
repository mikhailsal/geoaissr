<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { formatNumber } from '../i18n/format';

  let {
    total,
    earned,
  }: {
    total?: number;
    earned?: number;
  } = $props();
</script>

<span class="scores">
  {#if total !== undefined}
    <strong class="total"
      ><span class="sr-only">{stats.scoreAfter} </span>{formatNumber(total)}</strong
    >
  {:else}
    <span class="unavailable" title={stats.noScore}>
      <span aria-hidden="true">—</span><span class="sr-only">{stats.noScore}</span>
    </span>
  {/if}
  {#if earned !== undefined}
    <span class="earned" title={stats.roundPoints}
      ><span class="sr-only">{stats.thisRound} </span>+{formatNumber(earned)}</span
    >
  {/if}
</span>

<style>
  .scores {
    display: grid;
    text-align: end;
    font-variant-numeric: tabular-nums;
    line-height: 1.25;
    white-space: nowrap;
  }
  .total {
    font-size: var(--replay-score-size, var(--text-lg));
    font-weight: 700;
  }
  .earned,
  .unavailable {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
</style>
