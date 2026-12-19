<script lang="ts">
  import { Ellipsis } from '@lucide/svelte';
  import LobbyDialog from '../components/LobbyDialog.svelte';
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
  let open = $state(false);
  const owned = $derived(room.ownerId === account.profileId);
  function act(action: 'close' | 'leave', button: HTMLButtonElement) {
    void exit(action, room.id, { onConfirmed: () => button.closest('dialog')?.close() });
  }
</script>

{#if seated || owned || account.isOwner}
  <button
    class="btn more"
    aria-label="Действия с комнатой «{room.name}»"
    aria-haspopup="dialog"
    onclick={() => {
      open = true;
    }}
  >
    <Ellipsis size={24} aria-hidden="true" />
  </button>
  {#if open}
    <LobbyDialog
      title={room.name}
      onClose={() => {
        open = false;
      }}
    >
      <div class="account-actions">
        {#if seated && !owned}
          <button
            class="btn"
            onclick={(event) => {
              act('leave', event.currentTarget);
            }}>Покинуть комнату</button
          >
        {/if}
        {#if account.isOwner || owned}
          <button
            class="btn btn-danger"
            onclick={(event) => {
              act('close', event.currentTarget);
            }}>Закрыть комнату</button
          >
        {/if}
      </div>
    </LobbyDialog>
  {/if}
{/if}

<style>
  .more {
    width: var(--control-h);
    padding: 0;
    background: var(--asphalt-800);
  }
  .account-actions {
    overflow-wrap: anywhere;
  }
</style>
