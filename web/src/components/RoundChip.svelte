<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';
  import { liveGoalLabel, roundTitle } from '../lib/match-goal';
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { UI } from '../i18n/messages';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  interface Props {
    roundNumber: number;
    totalRounds: number;
    growth: RoundGrowthSettings;
    goal?: ClientViewState;
  }

  let { roundNumber, totalRounds, growth, goal }: Props = $props();
  const label = $derived(goal && liveGoalLabel(goal));
</script>

<div class="round-chip panel" class:dynamic={!!label}>
  <span>{goal ? roundTitle(goal) : UI.round.roundTitle(roundNumber, totalRounds)}</span>
  <RoundGrowthTag {roundNumber} settings={growth} compact={!!label} />
  {#if label}<strong data-testid="live-goal">{label}</strong>{/if}
</div>

<style>
  .round-chip {
    display: flex;
    gap: var(--sp-2);
    padding: 0.55rem 0.9rem;
    font-family: var(--font-display);
    font-size: 0.88rem;
    background-color: var(--asphalt-900);
  }

  .dynamic {
    display: grid;
    grid-template-columns: auto auto;
    gap: 0 var(--sp-2);
    padding: var(--sp-1) var(--sp-2);
    font: 600 0.8125rem/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  strong {
    grid-column: 1 / -1;
    color: var(--paper-dim);
  }
</style>
