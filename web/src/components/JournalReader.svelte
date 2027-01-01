<script lang="ts">
  import { botCopy as ui } from '../i18n/bots';
  import { countryLabel } from '../i18n/geography';
  import { onMount, untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { X } from '@lucide/svelte';
  import { UI } from '../i18n/messages';
  import { dismissOnBackdrop } from '../lib/dialog';
  import { JournalDetails, liveJournalBudget, type ReaderProps } from '../lib/journal-reader';
  import { focusableJournalScroll, lockJournalPage, wrapJournalFocus } from '../lib/journal-modal';
  import BotCard from './BotCard.svelte';
  import JournalTabs from './JournalTabs.svelte';

  let {
    roundNumber,
    country,
    bots,
    initialId,
    opener,
    fallback,
    onClose,
    loadBotCard,
    loadArchivedFrame,
  }: ReaderProps = $props();

  const panelId = $props.id();
  const details = new JournalDetails(liveJournalBudget);
  const places = new SvelteMap<string, { top: number; expanded: boolean; diagnostics: boolean }>();
  let dialog: HTMLDialogElement;
  let closeButton: HTMLButtonElement;
  let scrollport: HTMLDivElement;
  let activeId = $state(untrack(() => initialId));
  let expanded = $state(false);
  let diagnostics = $state(false);
  const bot = $derived(bots.find(({ entry }) => entry.id === activeId));
  const card = $derived(bot && details.read(bot));
  const ready = $derived(Boolean(card));

  onMount(() => {
    const unlock = lockJournalPage();
    dialog.showModal();
    return () => {
      details.cancelWait();
      unlock();
    };
  });

  $effect(() => {
    const selected = bot;
    if (!selected) {
      details.cancelWait();
      return;
    }
    untrack(() => {
      void details.request(selected, roundNumber, loadBotCard);
    });
  });

  // Only restore after the steps have mounted. A fresh accounting snapshot is not a new visit.
  $effect(() => {
    const top = places.get(activeId)?.top ?? 0;
    scrollport.scrollTop = ready ? top : 0;
  });

  function select(id: string): void {
    if (id === activeId) return;
    places.set(activeId, { top: scrollport.scrollTop, expanded, diagnostics });
    const place = places.get(id);
    expanded = place?.expanded ?? false;
    diagnostics = place?.diagnostics ?? false;
    activeId = id;
  }

  function dismiss(): void {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    if (!opener || document.activeElement !== opener) fallback()?.focus({ preventScroll: true });
    onClose();
  }
</script>

<dialog
  class="journal-reader"
  aria-label={ui.reasoning}
  bind:this={dialog}
  use:dismissOnBackdrop
  onclose={dismiss}
  onkeydown={wrapJournalFocus}
>
  {#if bot}
    <article class="bot-card" aria-label={`${ui.thoughts} ${bot.entry.name}`}>
      <header>
        <div class="heading">
          <div class="identity">
            <h2>{ui.reasoning}</h2>
            <span>{ui.round} {roundNumber}{country ? ` · ${countryLabel(country)}` : ''}</span>
          </div>
          <button
            bind:this={closeButton}
            type="button"
            class="btn close-btn"
            aria-label={UI.results.hideWhyBtn}
            onclick={() => {
              dialog.close();
            }}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {#if bots.length > 1}
          <JournalTabs {bots} {activeId} {select} {panelId} />
        {/if}
      </header>
      <div
        class="journal-scroll"
        bind:this={scrollport}
        id={panelId}
        role={bots.length > 1 ? 'tabpanel' : 'region'}
        aria-label={bot.entry.name}
        use:focusableJournalScroll
      >
        <div>
          {#key activeId}
            {#if card}
              <BotCard
                entry={card}
                legacy={bot.kind === 'legacy'}
                recovered={bot.kind === 'ready' && bot.recovered}
                {loadArchivedFrame}
                bind:expanded
                bind:diagnostics
              />
            {:else if card === null}
              <p role="status">{UI.final.botCardFailed}</p>
              <button
                type="button"
                class="btn"
                onclick={() => {
                  closeButton.focus({ preventScroll: true });
                  void details.request(bot, roundNumber, loadBotCard, true);
                }}>{ui.retry}</button
              >
            {:else}
              <p role="status">{UI.final.botCardPending}</p>
            {/if}
          {/key}
        </div>
      </div>
    </article>
  {/if}
</dialog>

<style>
  .journal-reader {
    width: min(960px, 100% - 24px);
    max-width: none;
    height: 90dvh;
    max-height: 90dvh;
    padding: 0;
    overflow: clip;
    background: var(--asphalt-900);
    color: var(--paper);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-panel);
    --gutter: clamp(12px, 3vw, 32px);
  }
  .journal-reader::backdrop {
    background: var(--asphalt-900);
    opacity: 0.8;
  }
  .bot-card {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
    height: 100%;
    overflow-wrap: anywhere;
  }
  header {
    background: var(--asphalt-800);
    padding: var(--sp-2) var(--gutter);
    border-bottom: 1px solid var(--line);
  }
  .heading,
  .identity {
    display: flex;
    gap: var(--sp-3);
    align-items: center;
    justify-content: space-between;
  }
  .identity {
    align-items: baseline;
    justify-content: flex-start;
    flex-wrap: wrap;
    row-gap: 0;
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  h2 {
    font: 700 clamp(16px, 3vw, 20px)/1.3 var(--font-display);
    margin: 0;
    color: var(--paper);
  }
  .close-btn {
    min-width: var(--control-h);
    padding: 0;
  }
  .journal-scroll {
    overflow: auto;
    overscroll-behavior: contain;
    padding: var(--sp-4) var(--gutter) var(--sp-8);
    outline-offset: -3px;
  }
</style>
