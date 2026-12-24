<script lang="ts">
  import { Plus, Square, SquareCheck } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { addOffHint, lobbyCapacity } from '../lib/lobby-number';
  import { MAX_SAVED_BOTS, type ClientViewState } from '$shared/protocol';
  import { eyesModel } from '$shared/play-style';
  import { formatSecondsOnly } from '../i18n/format';
  import { RU } from '../i18n/ru';
  import { fallbackNote } from '../lib/play-style';
  import { currentVisionCheck } from './bot-list-vision';
  import LobbyDialog from './LobbyDialog.svelte';

  interface Props {
    view: ClientViewState;
    connected: boolean;
    checkingVisionBotIds: ReadonlyMap<string, unknown>;
    pending: boolean;
    error: string | null | undefined;
    onClose: () => void;
    onEdit: (event: MouseEvent, botId: string) => void;
    onAdd: () => void;
    onCopy: (botId: string) => void;
    onToggle: (botId: string, enabled: boolean) => void;
    onRemove: (botId: string) => void;
  }

  let {
    view,
    connected,
    checkingVisionBotIds,
    pending,
    error,
    onClose,
    onEdit,
    onAdd,
    onCopy,
    onToggle,
    onRemove,
  }: Props = $props();
  const limitId = $props.id();
  const questionId = `${limitId}-question`;
  const bots = $derived(view.bots);
  const capacity = $derived(lobbyCapacity(view.players.length, bots, view.ghosts?.length));
  const full = $derived(capacity.savedFull);
  const seatId = `${limitId}-seats`;
  const addHintId = `${limitId}-add`;
  const busy = $derived(!connected || pending);
  let list: HTMLUListElement;
  let add: HTMLButtonElement;
  let errorMessage: HTMLParagraphElement;
  let confirming = $state<string | null>(null);
  let announcement = $state('');
  let submitted = $state.raw<{
    kind: 'add' | 'copy' | 'toggle' | 'remove';
    button: HTMLButtonElement;
  } | null>(null);
  let selected = $state<{ id: string; index: number } | null>(null);

  function focusRow(index: number): void {
    const row = list.children.item(index);
    const toggle = row?.querySelector<HTMLButtonElement>('.toggle:enabled, .settings');
    row?.scrollIntoView({ block: 'nearest' });
    // In landscape a long pair of model IDs can be taller than the scrollport.
    (toggle ?? add).focus({ preventScroll: true });
    (toggle ?? add).scrollIntoView({ block: 'nearest' });
  }

  async function setConfirmation(id: string | null): Promise<void> {
    const target = id ?? confirming;
    confirming = id;
    await tick();
    const row = list.children.item(bots.findIndex((bot) => bot.id === target));
    row?.querySelector<HTMLButtonElement>(id ? '.cancel' : busy ? '.settings' : '.remove')?.focus();
  }

  function cancel(event: Event): void {
    if (confirming) {
      event.preventDefault();
      if (!pending) void setConfirmation(null);
    }
  }

  // Keep the same position if a row disappears, including removal from the wardrobe.
  $effect(() => {
    if (!selected || busy) return;
    const { id } = selected;
    const index = bots.findIndex((bot) => bot.id === id);
    if (index !== -1) {
      selected.index = index;
      return;
    }
    if (confirming === selected.id) confirming = null;
    focusRow(Math.min(selected.index, bots.length - 1));
    selected = null;
  });

  // The server publishes the new list before acknowledging our command. An unrelated
  // roster update alone must never steal focus or announce that a copy succeeded.
  $effect(() => {
    if (!connected) {
      submitted = null;
      return;
    }
    if (pending || !submitted) return;
    const { kind, button } = submitted;
    submitted = null;
    if (error) {
      button.focus({ preventScroll: true });
      errorMessage.scrollIntoView({ block: 'nearest' });
    } else if (kind === 'add' || kind === 'copy') {
      announcement =
        kind === 'copy'
          ? 'Копия создана. ИИ выключен.'
          : bots.at(-1)?.enabled
            ? 'ИИ добавлен.'
            : 'ИИ добавлен и выключен.';
      focusRow(bots.length - 1);
    } else if (kind === 'remove') {
      announcement = 'ИИ удалён.';
    } else if (button.disabled) {
      button.closest('li')?.querySelector<HTMLButtonElement>('.settings')?.focus();
    } else {
      button.focus();
    }
  });
</script>

<LobbyDialog title="Список ИИ" {onClose} onCancel={cancel}>
  <div class="summary">
    <div aria-live="polite" aria-atomic="true">
      <p>Играют: {capacity.playing} · Сохранено: {bots.length} из {MAX_SAVED_BOTS}</p>
      <p class:warning={capacity.overfull !== null}>{capacity.seats}</p>
    </div>
    <button
      bind:this={add}
      class="btn"
      class:btn-primary={!full && !busy}
      type="button"
      disabled={full || busy}
      aria-describedby={full ? limitId : capacity.enableBlocked ? addHintId : undefined}
      onclick={() => {
        announcement = '';
        submitted = { kind: 'add', button: add };
        onAdd();
      }}><Plus size={18} aria-hidden="true" />Добавить ИИ</button
    >
  </div>
  {#if full}
    <p id={limitId} class="limit">
      Сохранено максимум ИИ: {MAX_SAVED_BOTS}. Чтобы добавить или скопировать ИИ, удалите одного из
      списка.
    </p>
  {/if}
  {#if capacity.enableBlocked}
    <p id={seatId} class="limit" class:warning={capacity.overfull !== null} role="status">
      {capacity.enableBlocked}
    </p>
    {#if !full}<p id={addHintId} class="limit">{addOffHint}</p>{/if}
  {:else}
    <p class="limit">Выключенные ИИ не занимают мест в партии.</p>
  {/if}
  <p role="status" class="sr-only">{announcement}</p>
  {#if !connected || error}
    <p class="warning" bind:this={errorMessage} role="alert">
      {connected ? error : 'Нет соединения'}
    </p>
  {/if}
  <ul bind:this={list}>
    {#each bots as bot, index (bot.id)}
      {@const label = bots.some((other) => other.id !== bot.id && other.name === bot.name)
        ? `ИИ №${index + 1} · ${bot.name}`
        : bot.name}
      {@const blocked = !bot.enabled && capacity.enableBlocked !== null}
      {@const check = currentVisionCheck(bot, view.availableHarnesses)}
      {@const fallback = fallbackNote(bot, view.roundDurationSec)}
      <li data-bot-id={bot.id}>
        <div class="identity">
          <div class="details">
            <strong>{label}</strong>
            <p class="model">
              {#if bot.harness === 'api'}API ·
              {/if}{bot.model} · {#if bot.playStyle === 'detective'}{RU.playStyle.detective} · {RU
                  .playStyle.eyes}: {eyesModel(bot).model}{:else}{RU.playStyle.intuit}{/if}
            </p>
          </div>
          <button
            class="btn toggle"
            type="button"
            aria-label={`Участвует: ${label}`}
            aria-pressed={bot.enabled}
            disabled={busy || blocked}
            aria-describedby={blocked ? seatId : undefined}
            onclick={(event) => {
              submitted = { kind: 'toggle', button: event.currentTarget };
              onToggle(bot.id, !bot.enabled);
            }}
          >
            {#if bot.enabled}
              <SquareCheck size={18} aria-hidden="true" />
            {:else}
              <Square size={18} aria-hidden="true" />
            {/if}
            Участвует</button
          >
        </div>
        {#if blocked}<p class="warning">Нет места в партии. Выключите другого ИИ.</p>{/if}
        {#if fallback}<p class="model">{fallback}</p>{/if}
        {#if bot.disabledReason}<p class="warning">{bot.disabledReason}</p>{/if}
        <div class="bottom">
          {#if confirming === bot.id}
            <p id={questionId}>Удалить ИИ „{label}“?</p>
            <div class="actions">
              <button
                class="btn cancel"
                disabled={pending}
                aria-describedby={questionId}
                type="button"
                onclick={() => {
                  void setConfirmation(null);
                }}>Отмена</button
              >
              <button
                class="btn btn-danger"
                aria-describedby={questionId}
                type="button"
                disabled={busy}
                onclick={(event) => {
                  announcement = '';
                  submitted = { kind: 'remove', button: event.currentTarget };
                  onRemove(bot.id);
                }}>Удалить</button
              >
            </div>
          {:else}
            <p class="vision" aria-live="polite">
              {#if checkingVisionBotIds.has(bot.id)}{RU.lobby.visionRunning}
              {:else if !check}Зрение: не проверено
              {:else if check.passed}<span class="passed"
                  >Зрение: проверено за {formatSecondsOnly(check.elapsedMs / 1000)}</span
                >
              {:else}<span class="warning">Зрение: ошибка</span>{/if}
            </p>
            <div class="actions">
              <button
                class="btn settings"
                type="button"
                aria-label={`Настройки: ${label}`}
                onclick={(event) => {
                  if (!pending || submitted?.kind !== 'remove') {
                    selected = { id: bot.id, index };
                    confirming = null;
                  }
                  onEdit(event, bot.id);
                }}>Настройки</button
              >
              <button
                class="btn"
                type="button"
                aria-label={`Копировать: ${label}`}
                disabled={busy || full}
                aria-describedby={full ? limitId : undefined}
                onclick={(event) => {
                  announcement = '';
                  submitted = { kind: 'copy', button: event.currentTarget };
                  onCopy(bot.id);
                }}>Копировать</button
              >
              <button
                class="btn remove"
                type="button"
                aria-label={`Удалить: ${label}`}
                disabled={busy}
                onclick={() => {
                  selected = { id: bot.id, index };
                  void setConfirmation(bot.id);
                }}>Удалить</button
              >
            </div>
          {/if}
        </div>
      </li>
    {:else}
      <li>В списке пока нет ИИ.</li>
    {/each}
  </ul>
</LobbyDialog>

<style>
  p,
  ul {
    margin: 0;
  }
  ul {
    list-style: none;
    padding: 0;
    margin-top: var(--sp-3);
  }
  li {
    display: grid;
    gap: var(--sp-2);
    border-top: 1px solid var(--line);
    padding: var(--sp-3) 0;
    overflow-wrap: anywhere;
    scroll-margin-block: var(--sp-2);
  }
  li:last-child {
    padding-bottom: 0;
  }
  .summary,
  .bottom,
  .identity,
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  .identity {
    align-items: flex-start;
  }
  .btn {
    scroll-margin-block: var(--sp-2);
  }
  .details {
    flex: 1 1 8rem;
    min-width: 0;
  }
  .model,
  .vision,
  .limit {
    font-size: 0.875rem;
    color: var(--paper-dim);
  }
  .model {
    margin-top: var(--sp-1);
  }
  .limit,
  [role='alert'] {
    margin-top: var(--sp-2);
    overflow-wrap: anywhere;
  }
  .actions {
    justify-content: flex-start;
  }
  li .btn {
    font-size: 0.875rem;
    padding-inline: var(--sp-3);
  }
  .toggle {
    min-width: 7rem;
    color: var(--paper-dim);
  }
  .toggle[aria-pressed='true'],
  .passed {
    color: var(--ok);
  }
  .warning {
    color: var(--signal);
  }
  @media (max-width: 520px) {
    .summary,
    .bottom {
      flex-direction: column;
      align-items: stretch;
    }
    .actions .btn {
      flex: auto;
    }
  }
</style>
