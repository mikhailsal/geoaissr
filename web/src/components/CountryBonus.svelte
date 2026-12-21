<script lang="ts">
  import { Flag } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';

  let { points, compact = false }: { points?: number; compact?: boolean } = $props();
</script>

{#if points !== undefined}
  <span class="bonus" class:compact title="Бонус за страну включён в очки за раунд">
    <Flag size={compact ? 12 : 14} aria-hidden="true" />
    <span
      ><span class="sr-only">В том числе </span><span
        >+{formatNumberRu(points)}<span class:sr-only={compact}>&nbsp;за страну</span></span
      ></span
    >
  </span>
{/if}

<style>
  .bonus {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    color: var(--ok);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .compact {
    display: inline-flex;
    white-space: nowrap;
    gap: 2px;
    line-height: 1.25;
  }
</style>
