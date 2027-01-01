<script lang="ts">
  import { roundCopy } from '../i18n/round';
  import { MAX_ROUND_SCORE, applyRoundGrowth, roundGrowthFactor } from '$shared/score';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { formatPercent } from '../i18n/format';
  import { UI } from '../i18n/messages';

  // A replay of a match without growth has no settings to pass.
  let {
    roundNumber,
    settings,
    compact = false,
  }: { roundNumber: number; settings?: RoundGrowthSettings; compact?: boolean } = $props();

  const factor = $derived(settings ? roundGrowthFactor(roundNumber, settings) : 1);
</script>

{#if settings && factor > 1}
  <span
    class="growth"
    data-testid="round-growth-tag"
    title={UI.round.growthTitle(applyRoundGrowth(MAX_ROUND_SCORE, roundNumber, settings))}
  >
    {#if compact}<span class="sr-only">{roundCopy.points}&nbsp;</span>+{formatPercent(
        (factor - 1) * 100,
      )}%{:else}{UI.round.growthTag(factor)}{/if}
  </span>
{/if}

<style>
  .growth {
    color: var(--paint);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
