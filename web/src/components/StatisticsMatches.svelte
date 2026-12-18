<script lang="ts">
  import CountryName from './CountryName.svelte';
  import { ChevronRight } from '@lucide/svelte';
  import { getRegionLabelRu } from '$shared/regions';
  import type { StatisticsMatch } from '$shared/statistics';
  import { formatPointsRu, formatRoundsRu } from '../i18n/format';
  import { formatMatchDate, formatStatsMode } from '../lib/statistics';
  import Avatar from './Avatar.svelte';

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

<section class="panel matches" aria-label="Прошлые игры">
  {#each matches as game (game.id)}
    <button
      class="match"
      aria-pressed={selectedId === game.id}
      onclick={() => {
        onOpen(game.id);
      }}
    >
      <span>
        <strong>{formatMatchDate(game.endedAt)}</strong>
        <small>{formatStatsMode(game.map, game.moveEnabled, game.nmpz)}</small>
        <small
          ><CountryName name={getRegionLabelRu(game.region)} /> · {formatRoundsRu(
            game.playedRounds,
          )}{game.playedRounds < game.plannedRounds ? ` из ${game.plannedRounds}` : ''}</small
        >
        <span class="lineup">
          {#each game.participants as player (player.id)}
            <Avatar name={player.name} colorId={player.color} isAi={player.isAi} size="sm" />
          {/each}
        </span>
        <small
          >{formatPointsRu(game.score)} · {game.rank}-е место{game.roundGrowth
            ? ' · с ростом очков'
            : ''}</small
        >
      </span>
      <ChevronRight size={18} aria-hidden="true" />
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
  .match {
    display: flex;
    align-items: center;
    width: 100%;
    gap: var(--sp-2);
    text-align: start;
    cursor: pointer;
    background: none;
    border: 1px solid transparent;
    color: var(--paper);
  }
  .match:hover,
  .match[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .match[aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  small {
    display: block;
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .matches {
    padding: var(--sp-2);
  }
  .match {
    justify-content: space-between;
    border-bottom-color: var(--line);
    border-radius: var(--radius-sm);
    padding: var(--sp-3);
  }
  .match:last-child {
    border-bottom-color: transparent;
  }
  .match > span {
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .match :global(svg) {
    flex-shrink: 0;
  }
  .lineup {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
    margin-block: var(--sp-2);
  }
  .more {
    width: 100%;
    margin-top: var(--sp-2);
  }
  .page-error {
    color: var(--signal);
    padding-inline: var(--sp-2);
  }
  @media (max-width: 680px) {
    .matches {
      max-height: 290px;
      overflow: auto;
    }
  }
</style>
