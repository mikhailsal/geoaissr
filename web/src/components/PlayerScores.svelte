<script lang="ts">
  import { getParticipantColor } from '$shared/colors';
  import type { FinalEntryView } from '$shared/protocol';
  import { formatNumberRu } from '../i18n/format';

  let {
    players,
    maximum,
    scope,
    compact = false,
  }: {
    players: Pick<FinalEntryView, 'id' | 'name' | 'color' | 'totalScore'>[];
    maximum: number;
    scope: 'round' | 'match' | 'archive';
    compact?: boolean;
  } = $props();
  const limit = $derived(
    scope === 'archive' ? Math.max(maximum, ...players.map((p) => p.totalScore)) : maximum,
  );
</script>

<section class:compact aria-label={scope === 'round' ? 'Очки за раунд' : 'Очки за партию'}>
  {#each players as entry (entry.id)}
    <div style:--player={`var(${getParticipantColor(entry.color).cssVar})`}>
      <span title={entry.name}>{entry.name}</span>
      <b>{formatNumberRu(entry.totalScore)} <small>из {formatNumberRu(limit)}</small></b>
      <div class="track" aria-hidden="true">
        <i style:width={`${(100 * entry.totalScore) / limit}%`}></i>
      </div>
    </div>
  {/each}
</section>
{#if scope === 'archive'}
  <small>Шкала приблизительная. В этой партии лимит бонуса за страну не записан.</small>
{/if}

<style>
  section {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: var(--sp-2) var(--sp-3);
    min-width: 0;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
  }
  section.compact {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
    font-size: var(--text-xs);
    max-height: 9rem;
    overflow-y: auto;
  }
  section > div {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-1);
    overflow-wrap: anywhere;
  }
  span {
    flex: 1 1 4em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-left: var(--sp-1) solid var(--player);
    padding-left: var(--sp-1);
  }
  small {
    color: var(--paper-dim);
    font-weight: normal;
    font-size: inherit;
  }
  .track {
    width: 100%;
    height: 7px;
    background: var(--line);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  i {
    display: block;
    height: 100%;
    background: var(--player);
  }
</style>
