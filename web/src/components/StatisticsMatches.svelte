<script lang="ts">
  import CountryName from './CountryName.svelte';
  import { ChevronRight } from '@lucide/svelte';
  import { getRegionLabelRu } from '$shared/regions';
  import type { StatisticsMatch } from '$shared/statistics';
  import { formatDistanceRu, formatPointsRu, formatRoundsRu } from '../i18n/format';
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

<section class="matches" aria-label="Прошлые игры">
  {#each matches as game (game.id)}
    <button
      class="panel match"
      aria-pressed={selectedId === game.id}
      onclick={() => {
        onOpen(game.id);
      }}
    >
      <span>
        <strong>{formatMatchDate(game.endedAt)}</strong>
        <small>{formatStatsMode(game)}</small>
        <small
          ><CountryName name={getRegionLabelRu(game.region)} /> · {formatRoundsRu(
            game.playedRounds,
          )}{game.playedRounds < game.plannedRounds ? ` из ${game.plannedRounds}` : ''}</small
        >
        <span class="lineup">
          {#each game.participants as player (player.id)}
            <span class="person"
              ><Avatar
                name={player.name}
                colorId={player.color}
                isAi={player.isAi}
                size="sm"
              /><span aria-hidden="true">{player.name}</span></span
            >
          {/each}
        </span>
        <small
          ><b>{formatPointsRu(game.score)} · {game.rank}-е место</b>{game.roundGrowth
            ? ' · с ростом очков'
            : ''}</small
        >
        {#if game.metrics}
          <small
            >{game.metrics.averageDistanceKm === null
              ? 'Нет дистанций'
              : 'В среднем ' +
                formatDistanceRu(game.metrics.averageDistanceKm)}{#if game.metrics.countryAttempts}
              · Страны: {game.metrics.countryHits} из {game.metrics.countryAttempts}{/if}</small
          >
        {/if}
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
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
    gap: var(--sp-3);
  }
  .match {
    background: var(--asphalt-800);
    border-color: var(--line);
    justify-content: space-between;
    padding: var(--sp-4);
    min-width: 0;
  }
  .person {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    font-size: var(--text-xs);
    min-width: 0;
    max-width: 100%;
  }
  .match b {
    color: var(--paint);
  }
  .match strong {
    font-family: var(--font-display);
  }
  .matches .more,
  .page-error {
    grid-column: 1/-1;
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
</style>
