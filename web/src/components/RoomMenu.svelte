<script lang="ts">
  import { DoorOpen } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import LobbyDialog from './LobbyDialog.svelte';
  let { roomActions }: { roomActions: Snippet } = $props();
  let open = $state(false);
</script>

<button
  type="button"
  class="btn room-trigger"
  aria-label="Комната"
  title="Комната"
  aria-haspopup="dialog"
  onclick={() => {
    open = true;
  }}><DoorOpen size={18} aria-hidden="true" /><span>Комната</span></button
>

{#if open}
  <LobbyDialog
    title="Комната"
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
