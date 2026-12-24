<script lang="ts">
  import type { ClientViewState, PlayerView } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import ForceAdvanceDialog from './ForceAdvanceDialog.svelte';

  /** Readiness and confirmation for a screen the host leaves for everyone. */
  interface Props {
    view: ClientViewState;
    /** Humans who pressed «Готов» on this screen. */
    readyIds: readonly string[];
    /** Shown to guests: what the host's button will do. */
    waitText: string;
    goLabel: string;
    goPendingLabel: string;
    actionState: 'idle' | 'pending' | 'failed';
    connected: boolean;
    /** The question's button that leaves without those who are not ready. */
    goAnywayLabel: string;
    question: (players: PlayerView[]) => string;
    /** `force`: the host has seen the question. The server refuses an unforced leave while it waits. */
    onGo: (force: boolean, notReadyIds: string[]) => void;
    compact?: boolean;
    waitForFinalReaders?: boolean;
    onReady: () => void;
  }

  let {
    view,
    readyIds,
    waitText,
    goLabel,
    goPendingLabel,
    actionState,
    connected,
    goAnywayLabel,
    question,
    onGo,
    onReady,
    compact = false,
    waitForFinalReaders = false,
  }: Props = $props();

  let confirmOpen = $state(false);

  // Only the starting roster can ready up between Déjà Vu rounds. Lobby readers still count.
  const rosterOnly = $derived(view.phase === 'ROUND_RESULTS' && view.map === 'dejavu');
  // The host never marks themselves ready, and nobody waits for a player who has dropped off.
  const others = $derived(
    view.players.filter(
      (p) =>
        p.connected &&
        (!rosterOnly || !p.isSpectator) &&
        (!p.isHost || (waitForFinalReaders && p.viewingFinal)),
    ),
  );
  const notReady = $derived(others.filter((p) => !readyIds.includes(p.id)));
  const iAmReady = $derived(readyIds.includes(view.viewerId));
  const pending = $derived(actionState === 'pending' && !iAmReady);
  const pendingLabel = $derived(view.viewerIsHost ? goPendingLabel : RU.results.readyPending);

  $effect(() => {
    // The question is about the people named in it: once all of them are ready, it is moot.
    if (notReady.length === 0) confirmOpen = false;
  });

  function go(force: boolean): void {
    confirmOpen = false;
    onGo(force, force ? notReady.map((p) => p.id) : []);
  }
</script>

<div class="ready-footer" class:compact>
  <span class="muted" role="status">
    {#if !view.viewerIsHost}
      <span>{waitText}</span>
    {/if}
    {#if others.length > 0}
      <span class="count"
        >{RU.results.readyCount(others.length - notReady.length, others.length)}</span
      >
    {/if}
    {#if pending}<span class="sr-only">{pendingLabel}</span>{/if}
    {#if actionState === 'failed'}
      <span class="failure">{RU.results.actionFailed}</span>
    {/if}
  </span>
  {#if view.viewerIsHost}
    <button
      type="button"
      class="btn btn-primary"
      disabled={!connected || pending}
      aria-busy={pending}
      onclick={() => {
        if (notReady.length > 0) confirmOpen = true;
        else go(false);
      }}
    >
      {pending ? pendingLabel : goLabel}
    </button>
  {:else if !rosterOnly || !view.viewerIsSpectator}
    <button
      type="button"
      class="btn btn-primary"
      disabled={!connected || iAmReady || pending}
      aria-busy={pending}
      onclick={onReady}
    >
      {iAmReady ? RU.results.readyDone : pending ? pendingLabel : RU.results.readyBtn}
    </button>
  {/if}
</div>

{#if confirmOpen && notReady.length > 0}
  <ForceAdvanceDialog
    waiting={notReady}
    {connected}
    {question}
    goLabel={goAnywayLabel}
    onCancel={() => (confirmOpen = false)}
    onContinue={() => {
      go(true);
    }}
  />
{/if}

<style>
  .ready-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
  }

  .compact {
    font-size: var(--text-xs);
  }

  .ready-footer button[aria-busy='true'] {
    cursor: progress;
    opacity: 1;
  }

  .count {
    display: block;
  }

  .failure {
    display: block;
    color: var(--signal);
  }
</style>
