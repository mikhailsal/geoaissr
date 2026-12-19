<script lang="ts">
  import { DoorClosed } from '@lucide/svelte';
  import type { Account, Room, ExitRoom } from './api';

  let {
    room,
    account,
    seated,
    exit,
  }: {
    room: Room;
    account: Account;
    seated: boolean;
    exit: ExitRoom;
  } = $props();
  const owned = $derived(room.ownerId === account.profileId);
</script>

{#if seated && !owned}
  <button type="button" class="btn" onclick={() => exit('leave', room.id)}>Покинуть комнату</button>
{/if}
{#if account.isOwner || owned}
  {#if seated}
    <button type="button" class="btn btn-danger" onclick={() => exit('close', room.id)}
      >Закрыть комнату</button
    >
  {:else}
    <button
      type="button"
      class="btn close-room"
      aria-label="Закрыть комнату «{room.name}»"
      title="Закрыть комнату «{room.name}»"
      onclick={() => exit('close', room.id)}
    >
      <DoorClosed size={18} aria-hidden="true" />
    </button>
  {/if}
{/if}

<style>
  .close-room {
    width: var(--control-h);
    padding: 0;
    flex-shrink: 0;
  }
  .close-room:hover {
    color: var(--signal);
  }
</style>
