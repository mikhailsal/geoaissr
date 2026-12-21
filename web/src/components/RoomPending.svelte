<script lang="ts">
  import { RU } from '../i18n/ru';
  import InlineState from './InlineState.svelte';

  interface Props {
    failed: boolean;
    onRetry: () => void;
  }

  let { failed, onRetry }: Props = $props();
</script>

{#if failed}
  <InlineState
    variant="error"
    message={RU.connection.reconnectFailed}
    actionLabel={RU.join.retry}
    onAction={onRetry}
  />
{:else}
  <InlineState variant="loading" message="Загружаем комнату…" />
{/if}
