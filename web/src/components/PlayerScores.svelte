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
  const capacity = $derived(limit * players.length);
  const earned = $derived(players.reduce((sum, player) => sum + player.totalScore, 0));
  const summary = $derived(
    `Всего набрано ${formatNumberRu(earned)} из ${formatNumberRu(capacity)}. Серым показаны недобранные очки.`,
  );
</script>

<section class:compact aria-label={scope === 'round' ? 'Очки за раунд' : 'Очки за партию'}>
  <div class="legend">
    {#each players as entry (entry.id)}
      <div style:--player={`var(${getParticipantColor(entry.color).cssVar})`}>
        <span title={entry.name}>{entry.name}</span>
        <b>{formatNumberRu(entry.totalScore)} <small>из {formatNumberRu(limit)}</small></b>
      </div>
    {/each}
  </div>
  <div class="bar" role="img" aria-label={summary} title={summary}>
    {#each players as entry (entry.id)}
      <i
        class="track"
        style:background-color={`var(${getParticipantColor(entry.color).cssVar})`}
        style:width={`${(100 * entry.totalScore) / capacity}%`}
        title={`${entry.name} · ${formatNumberRu(entry.totalScore)}`}
      ></i>
    {/each}
  </div>
</section>
{#if scope === 'archive'}
  <small>Шкала приблизительная. В этой партии лимит бонуса за страну не записан.</small>
{/if}

<style>
  section {
    min-width: 0;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
  }
  .legend {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
    gap: var(--sp-2) var(--sp-4);
  }
  .compact .legend {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
    font-size: var(--text-xs);
    max-height: 9rem;
    overflow-y: auto;
  }
  .legend > div {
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
  .bar {
    display: flex;
    margin-top: var(--sp-2);
    height: 7px;
    background: var(--line);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  section + small {
    display: block;
    margin-top: var(--sp-2);
    font-size: var(--text-xs);
  }
</style>
