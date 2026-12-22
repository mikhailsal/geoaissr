<script lang="ts">
  import { Plus } from '@lucide/svelte';
  import { MAX_BOTS } from '$shared/protocol';

  let {
    bots,
    actorId,
    connected,
    botPending,
    onAdd,
    onOpen,
    onSelect,
  }: {
    bots: { id: string; name: string; slotLabel: string | null }[];
    actorId: string;
    connected: boolean;
    botPending: boolean;
    onAdd: () => void;
    onOpen: () => void;
    onSelect: (id: string) => void;
  } = $props();
  const capacityId = $props.id();
  const full = $derived(bots.length >= MAX_BOTS);
</script>

{#if !full}
  <button
    type="button"
    class="btn add"
    aria-label="Добавить ИИ"
    title="Добавить ИИ"
    disabled={!connected}
    aria-disabled={botPending || !connected}
    onclick={onAdd}><Plus size={17} aria-hidden="true" /><span>Добавить ИИ</span></button
  >
{/if}
<button
  type="button"
  class="btn"
  aria-label="Список ИИ"
  aria-describedby={full ? capacityId : undefined}
  aria-haspopup="dialog"
  onclick={(event) => {
    event.currentTarget.focus({ preventScroll: true });
    onOpen();
  }}
>
  Список ИИ{#if full}
    · {bots.length}/{MAX_BOTS}{/if}
</button>
{#if full}
  <span hidden id={capacityId}>Мест занято: {bots.length} из {MAX_BOTS}</span>
{/if}
{#if bots.length}
  <select
    class="field-select"
    aria-label="Жесты персонажа"
    value={actorId}
    onchange={(event) => {
      onSelect(event.currentTarget.value);
    }}
  >
    <option value="">Мой персонаж</option>
    {#each bots as bot (bot.id)}
      <option value={bot.id}>{bot.slotLabel ?? `ИИ · ${bot.name}`}</option>
    {/each}
  </select>
{/if}

<style>
  .btn {
    flex: none;
    white-space: nowrap;
  }
  select {
    margin-inline-start: auto;
    width: 11rem;
    min-width: 0;
  }
  @container (max-width: 460px) {
    .btn,
    select {
      padding-inline: var(--sp-2);
      font-size: var(--text-xs);
    }
  }
  @container (max-width: 370px) {
    .add {
      width: var(--control-h);
      padding: 0;
    }
    .add span {
      display: none;
    }
    select {
      flex: 1;
    }
  }
</style>
