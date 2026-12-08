<script lang="ts">
  import { MAX_ROUND_SCORE, applyRoundGrowth, roundGrowthFactor } from '$shared/score';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';

  // A replay of a match without growth has no settings to pass.
  let { roundNumber, settings }: { roundNumber: number; settings?: RoundGrowthSettings } = $props();

  const factor = $derived(settings ? roundGrowthFactor(roundNumber, settings) : 1);
</script>

{#if settings && factor > 1}
  <span
    class="growth"
    data-testid="round-growth-tag"
    title={RU.round.growthTitle(applyRoundGrowth(MAX_ROUND_SCORE, roundNumber, settings))}
  >
    {RU.round.growthTag(factor)}
  </span>
{/if}

<style>
  .growth {
    color: var(--paint);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
