<script lang="ts">
  import { roomText } from '../i18n/shell';
  import { Info, X } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { canEnterRoom, type Directory } from './api';

  let { directory, dismiss }: { directory: Directory | null; dismiss: () => void } = $props();
  const message = roomText.missing;
  const canJoin = $derived.by(() => {
    const current = directory;
    return current?.rooms.some((room) => canEnterRoom(current, room));
  });

  onMount(() => {
    const timeout = setTimeout(dismiss, 10_000);
    return () => {
      clearTimeout(timeout);
    };
  });
</script>

<div class="panel notice">
  <Info size={20} aria-hidden="true" />
  <p role="alert" aria-live="polite">
    {canJoin ? `${message} ${roomText.chooseAnother}` : message}
  </p>
  <button class="btn" type="button" aria-label={roomText.dismiss} onclick={dismiss}>
    <X size={20} aria-hidden="true" />
  </button>
</div>

<style>
  .notice {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  button {
    width: var(--control-h);
    padding: 0;
  }
</style>
