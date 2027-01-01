<script lang="ts">
  import { displayPlayers } from '../lib/statistics';
  import { stats } from '../i18n/statistics';

  import type { StatisticsMatch, StatisticsOverview, StatisticsUpdate } from '$shared/statistics';
  import type { StatisticsData } from '../lib/statistics-data.svelte';
  import StatisticsMatches from './StatisticsMatches.svelte';
  import StatisticsPlayers from './StatisticsPlayers.svelte';

  let {
    data,
    overview,
    matches,
    history,
    excluded,
    activeMatch,
    onOpen,
    onUpdate,
  }: {
    data: StatisticsData;
    overview: StatisticsOverview;
    matches: StatisticsMatch[];
    history: boolean;
    excluded: boolean;
    activeMatch: string | null;
    onOpen: (id: string) => void;
    onUpdate: (update: StatisticsUpdate) => void;
  } = $props();
  const players = $derived(displayPlayers(overview.players));
</script>

{#if !excluded}
  <select
    class="player-select"
    aria-label={stats.whoseResults}
    value={data.playerId}
    disabled={data.saving}
    onchange={(event) => {
      data.selectPlayer(event.currentTarget.value);
    }}
  >
    {#each players as player (player.id)}
      <option value={player.id}>
        {player.name} · {player.id === 'self' ? stats.you : player.isAi ? stats.ai : stats.player}
      </option>
    {/each}
  </select>
{/if}
{#if history && !data.loading && !data.error}
  <StatisticsMatches
    {matches}
    {excluded}
    disabled={data.saving}
    selectedId={activeMatch}
    hasMore={!excluded && overview.nextOffset !== null}
    loadingMore={data.loadingMore}
    moreError={!excluded && data.moreError}
    {onOpen}
    {onUpdate}
    onMore={data.more}
  />
{:else if !excluded}
  <StatisticsPlayers
    disabled={data.saving}
    {players}
    playerId={data.playerId}
    selectPlayer={data.selectPlayer}
  />
{/if}

<style>
  .player-select {
    display: none;
  }
  @media (max-width: 999px) {
    .player-select {
      display: block;
      width: 100%;
      padding-inline: var(--sp-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-sm);
      background: var(--asphalt-700);
    }
    :global(.list) .player-select {
      margin-bottom: var(--sp-3);
    }
  }
</style>
