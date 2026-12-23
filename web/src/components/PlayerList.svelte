<script lang="ts">
  import type { BotRoundProgressView, PlayerView } from '$shared/protocol';
  import { Check } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import { RU } from '../i18n/ru';

  interface Props {
    players: readonly PlayerView[];
    botProgress?: readonly BotRoundProgressView[];
  }

  let { players, botProgress = [] }: Props = $props();

  const visibleHumans = $derived(players.filter((p) => !p.isSpectator));
</script>

<aside
  class="rail panel"
  class:dense={visibleHumans.length + botProgress.length >= 7}
  aria-label="Участники раунда"
>
  <ul class="list">
    {#each visibleHumans as p (p.id)}
      <li class="row" class:answered={p.confirmed}>
        <Avatar wins6h={p.wins6h} name={p.name} colorId={p.color} size="sm" dimmed={!p.connected} />
        {#if p.confirmed}<span class="mark" aria-hidden="true"
            ><Check size={10} strokeWidth={3.5} /></span
          >{/if}
        <div class="meta">
          <span class="name">{p.name}</span>
          <span class="status" class:done={p.confirmed} class:offline={!p.connected}>
            {#if !p.connected}
              {RU.lobby.offlineTag}
            {:else if !p.panoLoaded}
              {RU.round.loadingTag}
            {:else if p.confirmed}
              {RU.round.answeredTag}
            {:else}
              ищет…
            {/if}
          </span>
        </div>
      </li>
    {/each}

    {#each botProgress as bot (bot.id)}
      {@const botDone = bot.status === 'done' || bot.answered}
      <li class="row" class:answered={botDone}>
        <Avatar wins6h={bot.wins6h} name={bot.name} colorId={bot.color} isAi={true} size="sm" />
        {#if botDone}<span class="mark" aria-hidden="true"
            ><Check size={10} strokeWidth={3.5} /></span
          >{/if}
        <div class="meta">
          <span class="name">{bot.name}</span>
          <span class="status" class:done={botDone} class:aborted={bot.status === 'aborted'}>
            {#if botDone}
              {RU.round.answeredTag}
            {:else if bot.status === 'aborted'}
              {RU.round.abortedTag}
            {:else}
              {#if bot.playStyle === 'detective'}{RU.playStyle.detective.toLowerCase()} ·{/if}
              ход {bot.turnsUsed}/{bot.moveLimit}
            {/if}
          </span>
        </div>
      </li>
    {/each}
  </ul>
</aside>

<style>
  .rail {
    padding: var(--sp-2);
    max-width: 240px;
    background-color: var(--asphalt-900);
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }

  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
  }

  /* The names are hidden on a narrow screen: the mark alone says who has answered. */
  .mark {
    display: none;
    position: absolute;
    left: 18px;
    top: -3px;
    width: 14px;
    height: 14px;
    place-items: center;
    border-radius: 50%;
    border: 1px solid var(--asphalt-900);
    background-color: var(--ok);
    color: var(--asphalt-900);
  }

  .meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-size: 0.86rem;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .status {
    font-size: 0.75rem;
    color: var(--paper-dim);
  }

  .status.done {
    color: var(--ok);
  }

  .status.offline,
  .status.aborted {
    color: var(--signal);
  }

  /* Keep details accessible when the rail switches to avatars only. */
  @media (max-width: 1279px), (max-height: 660px) {
    .dense :global(.wins),
    .dense .meta {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .dense .mark {
      display: grid;
    }

    .dense .list {
      flex-wrap: wrap;
      max-height: min(45dvh, 280px);
    }

    .rail.dense {
      max-width: none;
    }
  }

  @media (max-width: 1279px) {
    .meta {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .mark {
      display: grid;
    }

    .list {
      flex-wrap: wrap;
      max-height: min(45dvh, 280px);
    }

    .rail {
      max-width: none;
    }
  }
</style>
