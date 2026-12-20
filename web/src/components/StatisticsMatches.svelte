<script lang="ts">
  import type { StatisticsMatch } from '$shared/statistics';
  import { formatMatchDate, formatStatsMode } from '../lib/statistics';
  let {
    matches,
    selectedId,
    hasMore,
    loadingMore,
    moreError,
    onOpen,
    onMore,
  }: {
    matches: StatisticsMatch[];
    selectedId: string | null;
    hasMore: boolean;
    loadingMore: boolean;
    moreError: boolean;
    onOpen: (id: string) => void;
    onMore: () => void;
  } = $props();
</script>

<section class="matches" class:compact={selectedId !== null} aria-label="Прошлые игры">
  {#each matches as game (game.id)}
    {@const opponents = game.participants
      .filter((p) => p.id !== game.viewer?.id)
      .map((p) => p.name)
      .join(' · ')}
    <button
      class="match"
      aria-pressed={selectedId === game.id}
      onclick={() => {
        onOpen(game.id);
      }}
    >
      <span class="line"
        ><strong>{formatMatchDate(game.endedAt)}</strong>
        <b><span class="sr-only">Моё место</span>#{game.viewer?.rank ?? game.rank}</b>
      </span>
      <span class="opponents" title={opponents}>{opponents || 'Одиночная игра'}</span>
      <small>{formatStatsMode(game)}{game.roundGrowth ? ' · с ростом очков' : ''}</small>
    </button>
  {/each}
  {#if moreError}
    <p class="page-error" role="alert">Не удалось загрузить следующую страницу.</p>
  {/if}
  {#if hasMore}
    <button
      class="btn more"
      disabled={loadingMore}
      onclick={() => {
        onMore();
      }}
    >
      {loadingMore ? 'Загружаем…' : 'Показать ещё'}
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
  .match {
    display: grid;
    gap: var(--sp-1);
    text-align: left;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    padding: var(--sp-3);
    background: var(--asphalt-800);
    font-size: var(--text-xs);
  }
  .match:hover,
  .match[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .match[aria-pressed='true'] {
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
    .compact .match {
      flex: none;
      width: min(260px, 90%);
      padding: var(--sp-1) var(--sp-2);
      gap: 0;
      scroll-snap-align: start;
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
