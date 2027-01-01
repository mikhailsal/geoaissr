<script lang="ts">
  import { shellText } from '../i18n/shell';
  import { DoorOpen } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import LobbyDialog from './LobbyDialog.svelte';
  let { roomActions }: { roomActions: Snippet } = $props();
  let open = $state(false);
</script>

<button
  type="button"
  class="btn room-trigger"
  aria-label={shellText.room}
  title={shellText.room}
  aria-haspopup="dialog"
  onclick={() => {
    open = true;
  }}><DoorOpen size={18} aria-hidden="true" /><span>{shellText.room}</span></button
>

{#if open}
  <LobbyDialog
    title={shellText.room}
    onClose={() => {
      open = false;
    }}
  >
    {@render roomActions()}
  </LobbyDialog>
{/if}

<style>
  @media (max-width: 1080px) {
    .room-trigger {
      width: var(--control-h);
      padding: 0;
    }
    .room-trigger span {
      display: none;
    }
  }
</style>
