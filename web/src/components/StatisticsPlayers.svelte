<script lang="ts">
  import { formatNumber } from '../i18n/format';
  import { stats } from '../i18n/statistics';

  import type { StatisticsPlayer } from '$shared/statistics';
  import Avatar from './Avatar.svelte';
  let {
    players,
    disabled,
    playerId,
    selectPlayer,
  }: {
    disabled: boolean;
    players: StatisticsPlayer[];
    playerId: string;
    selectPlayer: (id: string) => void;
  } = $props();
</script>

<div class="player-list">
  {#each players as player, index (player.id)}
    {#if index === 1}<span class="rule" aria-hidden="true"></span>{/if}
    <button
      class="player"
      {disabled}
      aria-pressed={playerId === player.id}
      onclick={() => {
        selectPlayer(player.id);
      }}
    >
      <Avatar name={player.name} colorId={player.color} isAi={player.isAi} size="sm" />
      <span
        >{player.name}<small
          >{player.id === 'self' ? stats.you : player.isAi ? stats.ai : stats.player}</small
        ></span
      >
      <span class="games" aria-label={`${stats.playerGames}: ${formatNumber(player.games)}`}
        >{formatNumber(player.games)}</span
      >
    </button>
  {/each}
</div>

<style>
  .player-list {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }
  .rule {
    border-top: 1px solid var(--line);
    margin: var(--sp-2) 0;
  }
  .player {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    background: var(--asphalt-800);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    padding: var(--sp-3);
    text-align: left;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .player-list:has(.player:nth-of-type(9)) .player {
    padding-block: var(--sp-2);
  }
  .player:hover,
  .player[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .player[aria-pressed='true'] {
    border-color: var(--paint);
  }
  small,
  .games {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  small {
    display: block;
  }
  .games {
    margin-inline-start: auto;
  }
  @media (max-width: 999px) {
    .player-list {
      display: none;
    }
  }
</style>
