<script lang="ts">
  import { resultText } from '../i18n/results';

  import { ghostName } from '../lib/ghost';
  import { getParticipantColor } from '$shared/colors';
  import type { FinalEntryView } from '$shared/protocol';
  import TeamScores from './TeamScores.svelte';
  import { formatNumber, formatScorePercent } from '../i18n/format';

  let {
    players,
    maximum,
    scope,
    compact = false,
    teams,
  }: {
    players: Pick<FinalEntryView, 'id' | 'name' | 'color' | 'isGhost' | 'totalScore'>[];
    maximum: number;
    scope: 'round' | 'match' | 'archive';
    compact?: boolean;
    teams?: { humans: number; ai: number };
  } = $props();
  const limit = $derived(
    scope === 'archive' ? Math.max(maximum, ...players.map((p) => p.totalScore)) : maximum,
  );
  // Individual scores are safe integers, but the combined total can be larger.
  const capacity = $derived(BigInt(limit) * BigInt(players.length));
  const earned = $derived(players.reduce((sum, player) => sum + BigInt(player.totalScore), 0n));
  function percentage(points: number | bigint, possible: number | bigint) {
    return (scope === 'archive' ? '≈' : '') + formatScorePercent(points, possible);
  }
  const summary = $derived(
    resultText.scoreSummary(
      formatNumber(earned),
      formatNumber(capacity),
      percentage(earned, capacity),
    ),
  );
</script>

<section
  class:compact
  class:mixed={!!teams}
  aria-label={scope === 'round' ? resultText.roundSummary : resultText.matchScore}
>
  {#if scope !== 'round'}
    <div class="legend">
      {#each players as entry (entry.id)}
        <div style:--player={`var(${getParticipantColor(entry.color).cssVar})`}>
          <span title={ghostName(entry)}>{ghostName(entry)}</span>
          {#if !teams}<b
              >{formatNumber(entry.totalScore)}
              <small>{resultText.of} {formatNumber(limit)}</small></b
            >{/if}
          <strong>{percentage(entry.totalScore, limit)}</strong>
        </div>
      {/each}
    </div>
  {/if}
  {#if teams}
    <TeamScores {scope} maximum={limit} humans={teams.humans} ai={teams.ai} />
  {:else}
    <div class="bar" role="img" aria-label={summary} title={summary}>
      {#each players as entry (entry.id)}
        <i
          class="track"
          style:background-color={`var(${getParticipantColor(entry.color).cssVar})`}
          style:width={`${(100 * entry.totalScore) / Number(capacity)}%`}
          title={`${ghostName(entry)} · ${formatNumber(entry.totalScore)} · ${percentage(entry.totalScore, limit)}`}
        ></i>
      {/each}
    </div>
  {/if}
  {#if players.length > 1}
    <div class="combined">
      <span>{resultText.combined}</span>
      <b>{formatNumber(earned)} <small>{resultText.of} {formatNumber(capacity)}</small></b>
      <strong>{percentage(earned, capacity)}</strong>
    </div>
  {/if}
</section>
{#if scope === 'archive'}
  <small>{resultText.approximate}</small>
{/if}

<style>
  section {
    display: grid;
    gap: var(--sp-2);
    min-width: 0;
    font-size: var(--text-base);
    font-variant-numeric: tabular-nums;
  }
  .legend {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
    gap: var(--sp-2) var(--sp-4);
  }
  .compact {
    font-size: var(--text-xs);
  }
  .compact .legend {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 215px), 1fr));
    max-height: 7rem;
    overflow-y: auto;
  }
  .mixed .legend {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr));
  }
  .combined,
  .legend > div {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }
  b,
  strong {
    white-space: nowrap;
  }
  strong {
    color: var(--paint);
  }
  .combined {
    font-size: var(--text-xs);
  }
  .combined span {
    margin-right: auto;
    color: var(--paper-dim);
  }
  .legend span {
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
