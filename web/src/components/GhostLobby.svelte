<script lang="ts">
  import { dejavu } from '../i18n/lobby';
  import type { ClientViewState } from '$shared/protocol';
  import { MAX_PARTICIPANTS } from '$shared/participant-limits';
  import { unranked, type GhostAction } from '../lib/ghost';
  import { formatNumber } from '../i18n/format';
  import Avatar from './Avatar.svelte';
  import GhostBadge from './GhostBadge.svelte';

  let {
    view,
    connected,
    onGhost,
  }: { view: ClientViewState; connected: boolean; onGhost: GhostAction } = $props();
  let open = $state(false);
  const ghosts = $derived(view.ghosts ?? []);
  const full = $derived(
    view.players.length + view.bots.filter((b) => b.enabled).length + ghosts.length >=
      MAX_PARTICIPANTS,
  );
</script>

<div class="roster">
  <p data-testid="ghost-unranked">{unranked}</p>
  <p>
    {dejavu.ghostHint}
  </p>
  {#each ghosts as seat (seat.id)}
    <div class="seat" data-testid="ghost-seat">
      <Avatar colorId={seat.color} name={seat.name} size="sm" dimmed />
      <GhostBadge />
      <span>{seat.name}</span>
      {#if view.removableGhostIds?.includes(seat.id)}
        <button
          type="button"
          class="btn"
          data-testid="ghost-remove"
          disabled={!connected}
          aria-label={`${dejavu.removeGhost}: ${seat.name}`}
          onclick={() => {
            onGhost({ ghostId: seat.id });
          }}>{dejavu.remove}</button
        >
      {/if}
    </div>
  {/each}
  {#if view.ghostChoices}
    <button
      type="button"
      class="btn"
      data-testid="ghost-add"
      aria-expanded={open}
      onclick={() => (open = !open)}>{dejavu.add}</button
    >
    {#if open}
      <p>{dejavu.share}</p>
      {#if full}<p role="status">{dejavu.full}</p>{/if}
      {#each view.ghostChoices as choice (choice.token)}
        <button
          type="button"
          class="btn choice"
          data-testid="ghost-choice"
          disabled={!connected || full || !choice.count}
          onclick={() => {
            onGhost({ token: choice.token });
          }}
        >
          {choice.self ? dejavu.mine : choice.name} · {dejavu.panoramas}
          {formatNumber(choice.count)}
        </button>
      {:else}
        <p>{dejavu.unavailable}</p>
      {/each}
    {/if}
  {/if}
</div>

<style>
  .roster {
    display: grid;
    gap: var(--sp-2);
    min-width: 0;
  }
  p {
    margin: 0;
    color: var(--paper-dim);
  }
  .seat {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
  }
  .seat span,
  .choice {
    overflow-wrap: anywhere;
    min-width: 0;
    white-space: normal;
  }
  .seat button {
    margin-left: auto;
  }
</style>
