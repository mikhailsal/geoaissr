<script lang="ts">
  import type { PlayerView } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import LobbyDialog from './LobbyDialog.svelte';

  let {
    waiting,
    cancellation,
    connected,
    question,
    goLabel,
    onCancel,
    onContinue,
  }: {
    waiting: PlayerView[];
    cancellation?: number;
    connected: boolean;
    question: (players: PlayerView[]) => string;
    goLabel: string;
    onCancel: () => void;
    onContinue: () => void;
  } = $props();

  let confirmed = $state(false);
  const roster = $derived(
    JSON.stringify([cancellation, waiting.map(({ id, viewingFinal }) => [id, viewingFinal])]),
  );
  $effect(() => {
    // A confirmation is for the players listed when the host checked the box.
    if (roster) confirmed = false;
  });
</script>

<LobbyDialog title={UI.results.notReadyTitle} onClose={onCancel}>
  <p class="question">{question(waiting)}</p>
  <label class="confirm">
    <input type="checkbox" bind:checked={confirmed} />
    {UI.results.notReadyConfirm}
  </label>
  <div class="actions">
    <!-- svelte-ignore a11y_autofocus (Focus the safe action when the user opens this dialog.) -->
    <button type="button" class="btn" autofocus onclick={onCancel}
      >{UI.results.notReadyCancel}</button
    >
    <button
      type="button"
      class="btn btn-primary"
      disabled={!connected || !confirmed}
      onclick={onContinue}>{goLabel}</button
    >
  </div>
</LobbyDialog>

<style>
  .question {
    margin: 0 0 var(--sp-3);
  }
  .confirm {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    width: fit-content;
    min-height: var(--control-h);
    cursor: pointer;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--sp-2);
    margin-top: var(--sp-2);
  }
</style>
