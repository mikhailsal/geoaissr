<script lang="ts">
  import type { ClientViewState } from '$shared/protocol';
  import { MAX_PARTICIPANTS } from '$shared/participant-limits';
  import { unranked, type GhostAction } from '../lib/ghost';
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
    Нужен хотя бы один призрак. Берём последние подходящие ответы из общих партий всех игроков. Если
    включён пуш, ваш ответ может сократить время призраку, а его ответ — вам.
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
          aria-label={`Убрать призрака: ${seat.name}`}
          onclick={() => {
            onGhost({ ghostId: seat.id });
          }}>Убрать</button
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
      onclick={() => (open = !open)}>Добавить призрака</button
    >
    {#if open}
      <p>Выберите «Мой призрак», чтобы показать свои прошлые ответы всем в этой партии.</p>
      {#if full}<p role="status">Все места заняты.</p>{/if}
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
          {choice.self ? 'Мой призрак' : choice.name} · Панорам: {choice.count}
        </button>
      {:else}
        <p>Нет других доступных призраков. Попробуйте изменить правила или регион.</p>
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
