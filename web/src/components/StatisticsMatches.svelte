<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { ghostName } from '../lib/ghost';
  import StatisticsMatchMenu from './StatisticsMatchMenu.svelte';
  import type { StatisticsMatch, StatisticsUpdate } from '$shared/statistics';
  import {
    formatMatchDate,
    formatStatsMode,
    formatStatsPlace,
    formatStatsRounds,
  } from '../lib/statistics';
  let {
    matches,
    excluded,
    disabled,
    onUpdate,
    selectedId,
    hasMore,
    loadingMore,
    moreError,
    onOpen,
    onMore,
  }: {
    matches: StatisticsMatch[];
    excluded: boolean;
    disabled: boolean;
    onUpdate: (update: StatisticsUpdate) => void;
    selectedId: string | null;
    hasMore: boolean;
    loadingMore: boolean;
    moreError: boolean;
    onOpen: (id: string) => void;
    onMore: () => void;
  } = $props();
</script>

<section
  class="matches"
  class:compact={selectedId !== null}
  aria-label={excluded ? stats.excluded : stats.history}
>
  {#each matches as game (game.id)}
    {@const opponents = game.participants
      .filter((p) => p.id !== game.viewer?.id)
      .map(ghostName)
      .join(' · ')}
    {@const rounds = formatStatsRounds(game, 'sidebar')}
    <div class="card">
      <button
        class="match"
        aria-pressed={selectedId === game.id}
        onclick={() => {
          onOpen(game.id);
        }}
      >
        <span class="line"
          ><strong>{formatMatchDate(game.endedAt)}</strong>
          <b><span class="sr-only">{stats.myRank}: </span>{formatStatsPlace(game, 'viewer')}</b>
        </span>
        <span class="opponents" title={opponents}>{opponents || stats.solo}</span>
        {#if rounds}<small>{rounds}</small>{/if}
        <small>{formatStatsMode(game)}{game.roundGrowth ? stats.growth : ''}</small>
      </button>
      <StatisticsMatchMenu {game} {excluded} {disabled} {onUpdate} />
    </div>
  {/each}
  {#if moreError}
    <p class="page-error" role="alert">{stats.nextError}</p>
  {/if}
  {#if hasMore}
    <button
      class="btn more"
      disabled={loadingMore || disabled}
      onclick={() => {
        onMore();
      }}
    >
      {loadingMore ? stats.loading : stats.showMore}
    </button>
  {/if}
</section>

<style>
  .matches {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sp-2);
    padding: 2px;
  }
  .card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 44px;
    align-items: center;
    background: var(--asphalt-800);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
  }
  .match {
    display: grid;
    gap: var(--sp-1);
    text-align: left;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    border: 0;
    padding: var(--sp-3) 0 var(--sp-3) var(--sp-3);
    border-radius: var(--radius-md);
    background: transparent;
    font-size: var(--text-xs);
  }
  .card:hover,
  .card:has([aria-pressed='true']) {
    background: var(--asphalt-700);
  }
  .card:has([aria-pressed='true']) {
    border-color: var(--paint);
  }
  .line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--sp-1);
  }
  b {
    color: var(--paint);
  }
  .opponents {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  small {
    color: var(--paper-dim);
    font-size: inherit;
  }
  .page-error {
    color: var(--signal);
  }
  @media (max-width: 999px) {
    .compact {
      display: flex;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      scrollbar-width: thin;
      margin-top: var(--sp-1);
    }
    .compact .card {
      flex: none;
      width: min(260px, 90%);
      scroll-snap-align: start;
    }
    .compact .match {
      padding: var(--sp-1) 0 var(--sp-1) var(--sp-2);
      gap: 0;
    }
    .compact small {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .more {
      flex: none;
    }
  }
</style>
