<script lang="ts">
  import { resultText } from '../i18n/results';

  import GhostBadge from './GhostBadge.svelte';
  import type { ClientViewState } from '$shared/protocol';
  import { formatNumber } from '../i18n/format';
  import DamageResult from './DamageResult.svelte';
  import ReadyMark from './ReadyMark.svelte';

  type MatchStandings = NonNullable<NonNullable<ClientViewState['results']>['matchStandings']>;

  interface Props {
    standings: MatchStandings;
    view: ClientViewState;
    /** Humans who pressed Ready on this results screen. */
    readyIds: readonly string[];
  }

  let { standings, view, readyIds }: Props = $props();
</script>

<div class="table-scroll">
  <table class="results-table" data-testid="match-standings-table">
    <thead>
      <tr>
        <th aria-label={resultText.matchRank}>#</th>
        <th>{resultText.player}</th>
        <th class="num-col"
          >{view.winCondition === 'damage' ? resultText.points : resultText.total}</th
        >
      </tr>
    </thead>
    <tbody>
      {#each standings as entry (entry.id)}
        {@const seat = view.damage?.find(({ id }) => id === entry.id)}
        <tr class:ready-row={readyIds.includes(entry.id)}>
          <td class="rank-cell">{view.winCondition === 'damage' && !seat ? '—' : entry.rank}</td>
          <td>
            <span class="p-name">{entry.name}</span>
            {#if entry.isGhost}<GhostBadge />{/if}
            {#if readyIds.includes(entry.id)}<ReadyMark />{/if}
            {#if view.winCondition === 'damage'}
              <DamageResult
                {seat}
                maximum={view.startingHealth}
                total={entry.totalScore}
                contestScore={entry.contestScore}
              />
            {/if}
          </td>
          <td class="num-col"><strong>{formatNumber(entry.totalScore)}</strong></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .table-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .results-table {
    width: 100%;
    border-collapse: collapse;
  }
  .results-table th {
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--line);
    color: var(--paper-dim);
    font-size: 0.78rem;
    text-align: left;
  }
  .results-table td {
    padding: 0.55rem 0.5rem;
    border-bottom: 1px solid var(--line);
  }
  .ready-row td:first-child {
    box-shadow: inset 3px 0 0 var(--ok);
  }
  .num-col {
    text-align: right !important;
  }
  .p-name {
    overflow-wrap: anywhere;
  }
</style>
