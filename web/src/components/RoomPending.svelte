<script lang="ts">
  import { RU } from '../i18n/ru';
  import InlineState from './InlineState.svelte';

  interface Props {
    failed: boolean;
    onRetry: () => void;
  }

  let { failed, onRetry }: Props = $props();
</script>

<main class="room-pending">
  {#if failed}
    <InlineState
      variant="error"
      message={RU.connection.reconnectFailed}
      actionLabel={RU.join.retry}
      onAction={onRetry}
    />
  {:else}
    <InlineState variant="loading" message="Подключаемся к комнате…" />
  {/if}
</main>

<style>
  .room-pending {
    display: grid;
    place-items: center;
    min-height: 100dvh;
    max-width: 560px;
    margin: 0 auto;
    padding: var(--sp-4);
  }
</style>
