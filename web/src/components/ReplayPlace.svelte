<script lang="ts">
  import { pluralizeRu } from '../i18n/format';
  import type { ReplayStanding } from '../lib/replay-standings';

  let { standing }: { standing?: ReplayStanding } = $props();

  const change = $derived(standing?.rankChange ?? 0);
  const magnitude = $derived(Math.abs(change));
  const description = $derived(
    `${change > 0 ? 'Подъём' : 'Снижение'} на ${pluralizeRu(magnitude, 'место', 'места', 'мест')} с прошлого раунда`,
  );
</script>

{#if standing && standing.rank !== null}
  <span class="placement">
    <span><span aria-hidden="true">#</span><span class="sr-only">Место </span>{standing.rank}</span>
    {#if change !== 0}
      <span class="change" class:up={change > 0} title={description}>
        <span aria-hidden="true">{change > 0 ? '↑' : '↓'}{magnitude}</span>
        <span class="sr-only">{description}</span>
      </span>
    {/if}
  </span>
{/if}

<style>
  .placement {
    display: inline-flex;
    gap: var(--sp-1);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .change {
    color: var(--signal);
    font-weight: 700;
  }
  .change.up {
    color: var(--ok);
  }
</style>
