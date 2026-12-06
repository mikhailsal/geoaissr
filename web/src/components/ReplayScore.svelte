<script lang="ts">
  import { formatNumberRu } from '../i18n/format';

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
      ><span class="sr-only">Счёт после раунда </span>{formatNumberRu(total)}</strong
    >
  {:else}
    <span class="unavailable" title="Накопленный счёт недоступен">
      <span aria-hidden="true">—</span><span class="sr-only">Накопленный счёт недоступен</span>
    </span>
  {/if}
  {#if earned !== undefined}
    <span class="earned" title="Очки за раунд"
      ><span class="sr-only">За раунд </span>+{formatNumberRu(earned)}</span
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
