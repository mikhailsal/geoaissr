<script lang="ts">
  import { botCopy as ui, botReason } from '../i18n/bots';
  import { locale } from '../i18n/locale';
  import { serviceMessage } from '../i18n/service';
  import { apiStartProblem } from '$shared/api-opponents';
  import type { ApiModelInfo, BotSlotLobbyView, HarnessCatalogEntry } from '$shared/protocol';
  import { formatSecondsOnly } from '../i18n/format';
  import { UI } from '../i18n/messages';
  import type { VisionToast } from '../lib/game-store.svelte';
  import { currentVisionCheck } from './bot-list-vision';

  interface Props {
    slot: BotSlotLobbyView;
    availableHarnesses: readonly HarnessCatalogEntry[];
    models: readonly ApiModelInfo[];
    isHost: boolean;
    isCheckingVision: boolean;
    visionToast?: VisionToast;
    onUpdate: (patch: Record<string, unknown>) => void;
    onCheckVision: () => void;
  }

  let {
    slot,
    availableHarnesses,
    models,
    isHost,
    isCheckingVision,
    visionToast,
    onUpdate,
    onCheckVision,
  }: Props = $props();

  const groups = [
    { source: 'free', label: ui.openRouter },
    { source: 'arena', label: 'Arena' },
    { source: 'configured', label: ui.configured },
  ] as const;
  const dollars = new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 });
  const price = (value: number | undefined) =>
    value === undefined ? '—' : `$${dollars.format(value)}`;

  function rate(model: ApiModelInfo): string {
    const { inputUsdPerMillion: input, outputUsdPerMillion: output } = model;
    if (model.source === 'free') return ui.free;
    if (input === undefined && output === undefined) return ui.unknownPrice;
    return ui.rate(price(input), price(output));
  }

  const panelId = $props.id();
  const selected = $derived(models.find((model) => model.id === slot.model));
  const check = $derived(currentVisionCheck(slot, availableHarnesses));
  const problem = $derived.by(() => {
    const reason = apiStartProblem(slot, availableHarnesses);
    return reason && serviceMessage(reason);
  });
</script>

<div class="slot-group panel">
  <label class="slot-field">
    <span class="slot-label">{ui.apiModel}</span>
    <select
      class="field-select"
      disabled={!isHost || !models.length || isCheckingVision}
      value={slot.model}
      aria-describedby="{panelId}-price"
      onchange={(event) => {
        const id = event.currentTarget.value;
        if (models.some((model) => model.id === id)) onUpdate({ model: id });
      }}
    >
      {#if !selected}
        <option value={slot.model} disabled>{slot.model} — {ui.unavailable}</option>
      {/if}
      {#each groups as group (group.source)}
        {@const choices = models.filter((model) => model.source === group.source)}
        {#if choices.length}
          <optgroup label={group.label}>
            {#each choices as model (model.id)}
              <option value={model.id}>{model.id} · {rate(model)}</option>
            {/each}
          </optgroup>
        {/if}
      {/each}
    </select>
  </label>
  <div id="{panelId}-price" class="slot-hint">
    {#if selected}
      {selected.id} · {rate(selected)}
    {:else if models.length}{problem}{:else}{ui.noApi}{/if}
  </div>
  <div id="{panelId}-hint" class="slot-hint">
    {ui.apiHint}
    {#if selected && selected.source !== 'free'}{ui.paid}{/if}
  </div>
  <div class="actions">
    <button
      type="button"
      class="btn"
      class:btn-primary={!!problem && !!selected}
      disabled={!isHost || isCheckingVision || !selected || slot.playStyle === 'detective'}
      aria-describedby="{panelId}-hint {panelId}-status"
      onclick={onCheckVision}
    >
      {isCheckingVision ? UI.lobby.visionRunning : UI.lobby.visionBtn}
    </button>
    <div class="status" id="{panelId}-status" role="status">
      {#if !isCheckingVision && visionToast && !visionToast.passed && visionToast.message !== check?.error}
        <div class="error">{ui.last}: {botReason(visionToast.message)}</div>
      {/if}
      {#if isCheckingVision}
        {ui.checking}
      {:else if check?.passed && !problem}
        <strong>{ui.passed}</strong> {ui.elapsed} {formatSecondsOnly(check.elapsedMs / 1000)}.
      {:else if check && !check.passed}
        <span class="error">{botReason(check.error || ui.failed)}</span>
        {ui.retryCheck}
      {:else if selected}
        {#if slot.lastVisionCheck?.passed}{ui.invalid}{/if}
        {problem}
      {/if}
    </div>
  </div>
</div>

<style>
  .panel {
    background: var(--asphalt-800);
    padding: var(--sp-3);
    border-radius: var(--radius-sm);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }

  .status {
    flex: 1 1 13rem;
    font-size: 0.85rem;
  }

  strong {
    color: var(--ok);
  }

  .error {
    color: var(--paint);
  }
</style>
