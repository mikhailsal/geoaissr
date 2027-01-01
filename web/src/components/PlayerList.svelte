<script lang="ts">
  import { goals } from '../i18n/lobby';
  import type { BotRoundProgressView, DamageSeat, PlayerView } from '$shared/protocol';
  import { DEFAULT_STARTING_HEALTH } from '$shared/storage-schemas';
  import { formatNumber } from '../i18n/format';
  import HealthBar from './HealthBar.svelte';
  import { Check } from '@lucide/svelte';
  import Avatar from './Avatar.svelte';
  import { UI } from '../i18n/messages';

  interface Props {
    players: readonly PlayerView[];
    damage?: readonly DamageSeat[];
    startingHealth?: number;
    botProgress?: readonly BotRoundProgressView[];
  }

  let {
    players,
    botProgress = [],
    damage,
    startingHealth = DEFAULT_STARTING_HEALTH,
  }: Props = $props();

  const visibleHumans = $derived(players.filter((p) => !p.isSpectator));
</script>

{#snippet health(id: string)}
  {#if damage}
    {@const entry = damage.find((d) => d.id === id)}
    <span class="vitals" data-testid="live-health">
      {#if entry}
        <span class="number">{formatNumber(entry.health)} HP</span>
        <HealthBar health={entry.health} maximum={startingHealth} />
      {:else}
        <span class="number">{goals.unranked}</span>
        <span class="unranked" aria-hidden="true"></span>
      {/if}
    </span>
  {/if}
{/snippet}

<aside
  class="rail panel"
  class:combat={!!damage}
  class:dense={visibleHumans.length + botProgress.length >= 7}
  aria-label={goals.participants}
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
              {UI.lobby.offlineTag}
            {:else if !p.panoLoaded}
              {UI.round.loadingTag}
            {:else if p.confirmed}
              {UI.round.answeredTag}
            {:else}
              {goals.searching}
            {/if}
          </span>
        </div>
        {@render health(p.id)}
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
              {UI.round.answeredTag}
            {:else if bot.status === 'aborted'}
              {UI.round.abortedTag}
            {:else}
              {#if bot.playStyle === 'detective'}{UI.playStyle.detective.toLowerCase()} ·{/if}
              {goals.turn}
              {bot.turnsUsed}/{bot.moveLimit}
            {/if}
          </span>
        </div>
        {@render health(bot.id)}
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

  .combat .status {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .vitals {
    --health-height: 5px;
    display: grid;
    gap: var(--sp-1);
    width: 5.5rem;
    flex-shrink: 0;
    margin-left: auto;
    white-space: nowrap;
    text-align: right;
    font: 600 0.75rem/1.2 var(--font-ui);
    font-variant-numeric: tabular-nums;
  }

  .unranked {
    border-top: 2px dashed var(--paper-dim);
  }

  /* On small displays fit six avatars per column and keep the fill below the AI badge. */
  @media (max-width: 1279px), (max-height: 660px) {
    .dense .meta,
    .dense :global(.wins),
    .combat :global(.wins),
    .combat .meta,
    .combat .number {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .combat .row {
      flex-direction: column;
      justify-content: space-between;
      height: 40px;
      gap: 0;
    }

    .dense .mark,
    .combat .mark {
      display: grid;
    }

    .combat .vitals {
      width: 28px;
      height: var(--health-height);
      align-items: center;
    }

    .combat .list {
      display: grid;
      grid-auto-flow: column;
      grid-template-rows: repeat(auto-fit, 40px);
    }

    .combat .list,
    .dense .list {
      flex-wrap: wrap;
      max-height: min(45dvh, 280px);
    }

    .rail.combat,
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
