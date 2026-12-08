<script lang="ts">
  import type { RoundGrowthSettings } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  interface Props {
    roundNumber: number;
    totalRounds: number;
    growth: RoundGrowthSettings;
  }

  let { roundNumber, totalRounds, growth }: Props = $props();
</script>

<div class="round-chip panel">
  <span>{RU.round.roundTitle(roundNumber, totalRounds)}</span>
  <RoundGrowthTag {roundNumber} settings={growth} />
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
</style>
