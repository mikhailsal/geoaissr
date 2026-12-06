<script lang="ts">
  import { Flag } from '@lucide/svelte';
  import { formatNumberRu } from '../i18n/format';

  let { points }: { points?: number } = $props();
</script>

{#if points && points > 0}
  <span class="bonus" title="Бонус включён в очки за раунд">
    <Flag size={14} aria-hidden="true" />
    <span
      ><span class="sr-only">В том числе </span><span>+{formatNumberRu(points)} за страну</span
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
</style>
