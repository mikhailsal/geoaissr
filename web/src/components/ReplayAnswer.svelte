<script lang="ts">
  import { stats } from '../i18n/statistics';

  import GhostAnswer from './GhostAnswer.svelte';
  import GhostBadge from './GhostBadge.svelte';
  import PreviousAnswer from './PreviousAnswer.svelte';
  import type { GhostAnswer as GhostDetails } from '$shared/ghost';
  import type { Previous } from '$shared/dejavu';
  import type { CountryBonusDisplay } from '../lib/country-bonus';
  import type { ParticipantColorId } from '$shared/colors';
  import { formatDistance, formatNumber } from '../i18n/format';
  import type { ReplayStanding } from '../lib/replay-standings';
  import Avatar from './Avatar.svelte';
  import CountryBonus from './CountryBonus.svelte';
  import ReplayPlace from './ReplayPlace.svelte';
  import ReplayScore from './ReplayScore.svelte';

  let {
    id,
    player,
    answer,
    standing,
    outOfContest = false,
    absent = false,
    selected,
    onclick,
  }: {
    id: string;
    player: { name: string; color: ParticipantColorId; isAi: boolean; isGhost?: true };
    answer?: CountryBonusDisplay & {
      lat: number | null;
      lng: number | null;
      roundScore: number;
      distanceKm: number | null;
      previous?: Previous;
      ghost?: GhostDetails;
    };
    standing?: ReplayStanding;
    outOfContest?: boolean;
    absent?: boolean;
    selected: boolean;
    onclick: (button: HTMLButtonElement) => void;
  } = $props();

  const canInspect = $derived(
    answer &&
      (player.isAi || !!answer.previous?.pin || (answer.lat !== null && answer.lng !== null)),
  );
</script>

<button
  type="button"
  class="answer"
  {id}
  disabled={!canInspect}
  aria-pressed={selected}
  aria-haspopup={player.isAi && canInspect ? 'dialog' : undefined}
  onclick={(event) => {
    onclick(event.currentTarget);
  }}
>
  <span class="identity">
    <Avatar
      dimmed={player.isGhost}
      name={player.name}
      colorId={player.color}
      isAi={player.isAi}
      size="sm"
    />
    <span class="who">
      <strong>{player.name}</strong>
      {#if player.isGhost}<GhostBadge />{/if}
      <small>
        {#if player.isAi}{stats.ai} ·
        {:else if !player.isGhost}<span class="sr-only">{stats.player} </span>{/if}
        {#if absent}
          {stats.absent}
        {:else if !answer}
          {stats.missingRound}
        {:else if answer.ghost}
          {#if answer.distanceKm !== null}{formatDistance(answer.distanceKm)} ·
          {/if}
          <GhostAnswer answer={answer.ghost} />
        {:else if answer.distanceKm === null}
          {stats.skipped}
        {:else}
          {formatDistance(answer.distanceKm)}
        {/if}
      </small>
      {#if outOfContest || standing?.outOfContest}
        <small>{stats.unranked}</small>
      {:else if standing?.damage}
        {@const seat = standing.damage}
        <small>
          {formatNumber(seat.health)} HP{#if seat.damage > 0}
            · −{formatNumber(seat.damage)}{/if}
          {#if seat.forfeitedRound !== undefined}
            · {seat.forfeitedAfter ? stats.leftAfter : stats.leftDuring} {seat.forfeitedRound}
          {:else if seat.eliminatedRound !== undefined}
            · {stats.knockout} {seat.eliminatedRound}
          {/if}
        </small>
      {/if}
      <CountryBonus entry={answer} />
    </span>
  </span>
  <span class="place"><ReplayPlace {standing} /></span>
  <ReplayScore total={standing?.totalScore} earned={answer?.roundScore} />
  {#if answer?.previous && !player.isGhost}
    <span class="history"
      ><PreviousAnswer previous={answer.previous} currentKm={answer.distanceKm} /></span
    >
  {/if}
</button>

<style>
  .answer {
    display: grid;
    grid-template-columns: 3rem minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--sp-2);
    width: 100%;
    min-height: var(--control-h);
    padding: var(--sp-2);
    border: 1px solid transparent;
    border-bottom-color: var(--line);
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }
  .answer:hover:enabled,
  .answer[aria-pressed='true'] {
    background: var(--asphalt-700);
  }
  .answer:disabled {
    cursor: default;
  }
  .answer[aria-pressed='true'] {
    border-color: var(--paper-dim);
  }
  .history {
    grid-column: 1 / -1;
  }
  .identity {
    grid-area: 1 / 2;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-width: 0;
  }
  .place {
    grid-area: 1 / 1;
  }
  .who {
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
</style>
