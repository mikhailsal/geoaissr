<script lang="ts">
  import type { CountryBonusDisplay } from '../lib/country-bonus';
  import { Flag } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';

  let { entry, compact = false }: { entry?: CountryBonusDisplay; compact?: boolean } = $props();
  const points = $derived(entry?.countryBonusPoints);
  const earned = $derived(points !== undefined && points > 0);
  const title = $derived(
    earned
      ? 'Бонус за страну включён в очки за раунд'
      : entry?.countryBonusZeroReason === 'capped'
        ? 'Страна угадана, но достигнут лимит очков для бонуса.'
        : 'Страна угадана, но бонус не добавил очков',
  );
</script>

{#if points !== undefined}
  <span class={earned ? 'bonus' : 'bonus-zero'} class:compact {title}>
    <Flag size={compact ? 12 : 14} aria-hidden="true" />
    <span class="sr-only">{earned ? 'В том числе' : title} </span>
    <span>+{formatNumberRu(points)}<span class:sr-only={compact}>&nbsp;за страну</span></span>
  </span>
{/if}

<style>
  .bonus,
  .bonus-zero {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .bonus {
    color: var(--ok);
  }
  .bonus-zero {
    color: var(--paper-dim);
  }
  .compact {
    display: inline-flex;
    white-space: nowrap;
    gap: 2px;
    line-height: 1.25;
  }
</style>
