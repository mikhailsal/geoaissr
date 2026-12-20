<script lang="ts">
  import { getParticipantColor } from '$shared/colors';
  import { MAX_ROUND_SCORE, applyRoundGrowth, roundScoreMaximum } from '$shared/score';
  import type { ClientViewState } from '$shared/protocol';
  import { formatNumberRu } from '../i18n/format';
  import TeamScores from './TeamScores.svelte';

  let { view, revealCount }: { view: ClientViewState; revealCount: number } = $props();
  const results = $derived(view.results);
  const maximum = $derived(roundScoreMaximum(view));
</script>

{#if results && results.entries.length > 0 && revealCount >= results.entries.length}
  {#if results.humanVsAi.visible}
    <TeamScores
      maximum={{ humans: maximum, ai: applyRoundGrowth(MAX_ROUND_SCORE, view.roundNumber, view) }}
      humans={results.humanVsAi.humansRound}
      ai={results.humanVsAi.aiRound}
    />
  {:else if !results.entries.some((entry) => entry.isAi)}
    <section aria-label="Очки за раунд">
      {#each results.entries as entry (entry.id)}
        <div style:--player={`var(${getParticipantColor(entry.color).cssVar})`}>
          <span title={entry.name}>{entry.name}</span>
          <b>{formatNumberRu(entry.roundScore)} <small>из {formatNumberRu(maximum)}</small></b>
          <div class="track" aria-hidden="true">
            <i style:width={`${(100 * entry.roundScore) / maximum}%`}></i>
          </div>
        </div>
      {/each}
    </section>
  {/if}
{/if}

<style>
  section {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
    gap: var(--sp-2) var(--sp-3);
    min-width: 0;
    max-height: 9rem;
    overflow-y: auto;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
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
