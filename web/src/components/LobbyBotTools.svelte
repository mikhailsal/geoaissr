<script lang="ts">
  import { lobby } from '../i18n/lobby';
  import { MAX_SAVED_BOTS } from '$shared/protocol';

  let {
    bots,
    savedCount,
    actorId,
    onOpen,
    onSelect,
  }: {
    bots: { id: string; name: string; slotLabel: string | null }[];
    savedCount: number;
    actorId: string;
    onOpen: () => void;
    onSelect: (id: string) => void;
  } = $props();
  const capacityId = $props.id();
  const full = $derived(savedCount >= MAX_SAVED_BOTS);
</script>

<button
  type="button"
  class="btn"
  aria-label={lobby.aiList}
  aria-describedby={full ? capacityId : undefined}
  aria-haspopup="dialog"
  onclick={(event) => {
    event.currentTarget.focus({ preventScroll: true });
    onOpen();
  }}
>
  {lobby.aiList}{#if full}
    · {savedCount}/{MAX_SAVED_BOTS}{/if}
</button>
{#if full}
  <span hidden id={capacityId}>{lobby.saved} {lobby.count(savedCount, MAX_SAVED_BOTS)}</span>
{/if}
{#if bots.length}
  <select
    class="field-select"
    aria-label={lobby.characterGestures}
    value={actorId}
    onchange={(event) => {
      onSelect(event.currentTarget.value);
    }}
  >
    <option value="">{lobby.character}</option>
    {#each bots as bot (bot.id)}
      <option value={bot.id}>{bot.slotLabel ?? `${lobby.ai} · ${bot.name}`}</option>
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
    select {
      flex: 1;
    }
  }
</style>
