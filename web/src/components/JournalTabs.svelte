<script lang="ts">
  import { botCopy as ui } from '../i18n/bots';

  import type { ReaderBot } from '../lib/journal-reader';

  let {
    bots,
    activeId,
    select,
    panelId,
  }: {
    bots: readonly ReaderBot[];
    activeId: string;
    select: (id: string) => void;
    panelId: string;
  } = $props();

  let list: HTMLDivElement;
  let width = $state(0);
  const index = $derived(bots.findIndex(({ entry }) => entry.id === activeId));

  function reveal(tab: HTMLElement, available: number): void {
    const start = tab.offsetLeft - list.scrollLeft;
    const end = start + tab.offsetWidth;
    if (start < 0) list.scrollLeft += start;
    else if (end > available) list.scrollLeft += end - available;
  }

  $effect(() => {
    const tab = list.children.item(index);
    if (tab instanceof HTMLElement) reveal(tab, width || list.clientWidth);
  });

  function choose(at: number): void {
    const bot = bots[at];
    const tab = list.children.item(at);
    if (!bot || !(tab instanceof HTMLElement)) return;
    select(bot.entry.id);
    tab.focus({ preventScroll: true });
    reveal(tab, list.clientWidth);
  }

  function move(event: KeyboardEvent): void {
    const count = bots.length;
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
        next = (index + count - 1) % count;
        break;
      case 'ArrowRight':
        next = (index + 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    choose(next);
  }
</script>

<div
  class="journal-tabs"
  role="tablist"
  aria-label={ui.roundBots}
  bind:this={list}
  bind:clientWidth={width}
>
  {#each bots as { entry }, at (entry.id)}
    <button
      type="button"
      role="tab"
      aria-selected={entry.id === activeId}
      aria-controls={panelId}
      tabindex={entry.id === activeId ? 0 : -1}
      onclick={() => {
        choose(at);
      }}
      onkeydown={move}
    >
      <span class="chip" style:background-color={`var(--${entry.color})`} aria-hidden="true"></span>
      <span class="name">{entry.name}</span>
    </button>
  {/each}
</div>

<style>
  .journal-tabs {
    position: relative;
    display: flex;
    gap: var(--sp-1);
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    padding-top: var(--sp-1);
  }
  button {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: var(--control-h);
    flex: none;
    max-width: 100%;
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-ai);
    border: 1px solid transparent;
    background: transparent;
    font: inherit;
    color: var(--paper-dim);
    cursor: pointer;
    outline-offset: -4px;
  }
  button:hover,
  button[aria-selected='true'] {
    color: var(--paper);
    background: var(--asphalt-700);
  }
  button[aria-selected='true'] {
    border-color: var(--paint);
    box-shadow: inset 0 -2px var(--paint);
  }
  .chip {
    width: var(--sp-3);
    height: var(--sp-3);
    flex: none;
    border-radius: 3px;
  }
  .name {
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
</style>
