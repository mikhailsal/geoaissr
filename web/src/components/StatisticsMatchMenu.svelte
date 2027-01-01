<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { EyeOff, MoreVertical, Undo2 } from '@lucide/svelte';
  import type { StatisticsMatch, StatisticsUpdate } from '$shared/statistics';
  import { formatMatchDate } from '../lib/statistics';

  let {
    game,
    excluded,
    disabled,
    onUpdate,
  }: {
    game: StatisticsMatch;
    excluded: boolean;
    disabled: boolean;
    onUpdate: (update: StatisticsUpdate) => void;
  } = $props();

  const menuId = $props.id();
  let trigger: HTMLButtonElement;
  let menu: HTMLDivElement;
  let item: HTMLButtonElement;
  let expanded = $state(false);

  function toggle() {
    expanded = menu.matches(':popover-open');
    if (!expanded) return;
    // The top layer escapes both the scrolling cards and the table's clipping edge.
    const rect = trigger.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(rect.right, window.innerWidth - 8) - menu.offsetWidth)}px`;
    const above = rect.bottom + menu.offsetHeight + 12 > window.innerHeight;
    menu.style.top = `${above ? Math.max(8, rect.top - menu.offsetHeight - 4) : rect.bottom + 4}px`;
    item.focus({ preventScroll: true });
  }

  function close() {
    menu.hidePopover();
    trigger.focus({ preventScroll: true });
  }
</script>

<button
  type="button"
  class="trigger"
  bind:this={trigger}
  {disabled}
  aria-label={`${stats.gameActions} · ${formatMatchDate(game.endedAt)}`}
  aria-haspopup="menu"
  aria-expanded={expanded}
  popovertarget={menuId}
  onkeydown={(event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      menu.showPopover();
    }
  }}><MoreVertical size={20} aria-hidden="true" /></button
>
<div
  id={menuId}
  popover="auto"
  role="menu"
  aria-label={stats.gameActions}
  bind:this={menu}
  ontoggle={toggle}
>
  <button
    type="button"
    role="menuitem"
    bind:this={item}
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === 'Tab') close();
    }}
    onclick={() => {
      close();
      onUpdate({ matchId: game.id, excluded: !excluded });
    }}
  >
    {#if excluded}
      <Undo2 size={17} aria-hidden="true" />{stats.restore}
    {:else}
      <EyeOff size={17} aria-hidden="true" />{stats.exclude}
    {/if}
  </button>
  <p>{stats.private}</p>
</div>

<style>
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--paper);
    background: transparent;
    border: 0;
    border-radius: var(--radius-sm);
  }
  .trigger {
    width: 44px;
    color: var(--paper-dim);
  }
  button:hover,
  .trigger[aria-expanded='true'] {
    background: var(--asphalt-700);
    color: var(--paint);
  }
  [popover] {
    position: fixed;
    inset: auto;
    margin: 0;
    width: min(264px, 100% - 16px);
    white-space: normal;
    padding: var(--sp-1);
    border-radius: var(--radius-md);
    background: var(--asphalt-800);
    border: 1px solid var(--line);
    box-shadow: var(--shadow-panel);
    text-align: left;
  }
  [role='menuitem'] {
    justify-content: flex-start;
    gap: var(--sp-2);
    padding-inline: var(--sp-2);
    font-size: var(--text-xs);
    font-weight: 600;
    width: 100%;
  }
  p {
    margin: var(--sp-2);
    padding-top: var(--sp-2);
    border-top: 1px solid var(--line);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    line-height: 1.5;
  }
</style>
