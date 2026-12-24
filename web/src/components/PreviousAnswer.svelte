<script lang="ts">
  import type { Previous } from '$shared/dejavu';
  import { previousAnswer } from '../lib/previous-answer';

  let { previous, currentKm }: { previous: Previous; currentKm: number | null } = $props();
  const details = $derived(previousAnswer(previous, currentKm));
</script>

<span class="comparison" data-testid="previous-answer">
  <span>
    {details.date} · <strong>{details.then} → {details.now}</strong>
    {#if details.change}
      ({details.change}){/if}
  </span>
  <span>{details.context}</span>
</span>

<style>
  .comparison {
    display: grid;
    color: var(--paper-dim);
    font-size: var(--text-xs);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  strong {
    color: var(--paper);
    font-weight: 600;
  }
</style>
