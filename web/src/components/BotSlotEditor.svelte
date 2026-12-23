<script lang="ts">
  import { hasTerminalControlCharacters } from '$shared/display-name';
  import { getParticipantColor, type ParticipantColorId } from '$shared/colors';
  import { slotHarnesses } from '$shared/play-style';
  import { currentVisionCheck } from './bot-list-vision';
  import ApiBotPanel from './ApiBotPanel.svelte';
  import BotPlayStyle from './BotPlayStyle.svelte';
  import BotSlotAdvanced from './BotSlotAdvanced.svelte';
  import ParticipantColorPicker from './ParticipantColorPicker.svelte';
  import type { DifficultyPreset } from '$shared/bot-tools';
  import type { BotSlotLobbyView, HarnessCatalogEntry } from '$shared/protocol';
  import type { VisionToast } from '../lib/game-store.svelte';
  import { formatSecondsOnly } from '../i18n/format';
  import { EFFORT_LABELS, PRESET_LABELS, RU } from '../i18n/ru';

  interface Props {
    config: BotSlotLobbyView;
    availableHarnesses: readonly HarnessCatalogEntry[];
    usedColors: readonly ParticipantColorId[];
    enableBlocked: string | null;
    isCheckingVision: boolean;
    visionToast?: VisionToast;
    isHost: boolean;
    /** The match's round duration: it caps the bot's budget and decides the play style. */
    roundDurationSec: number;
    nmpz?: boolean;
    onUpdate: (patch: Record<string, unknown>) => void;
    onApplyPreset: (preset: Exclude<DifficultyPreset, 'custom'>) => void;
    onCheckVision: () => void;
    onRemove: () => void;
    onResetWins?: () => void;
  }

  let {
    config: slot,
    availableHarnesses,
    usedColors,
    enableBlocked,
    isCheckingVision,
    visionToast,
    isHost,
    roundDurationSec,
    nmpz,
    onUpdate,
    onApplyPreset,
    onCheckVision,
    onRemove,
    onResetWins,
  }: Props = $props();

  const seatId = $props.id();
  let draftName = $state('');
  const invalidName = $derived(hasTerminalControlCharacters(draftName));
  let draftModel = $state('');
  let customModelMode = $state(false);

  const selectedHarness = $derived(availableHarnesses.find((h) => h.id === slot.harness));
  const modelChoices = $derived(selectedHarness?.models ?? []);
  const isDetective = $derived(slot.playStyle === 'detective');
  const isApi = $derived(slot.harness === 'api');
  const api = $derived(availableHarnesses.find((entry) => entry.id === 'api'));
  const apiModels = $derived(
    api?.available
      ? (api.apiModels?.filter((model) => model.checkId && api.models.includes(model.id)) ?? [])
      : [],
  );
  const showApi = $derived(isApi || (!isDetective && apiModels.length > 0));
  const unavailableApi = $derived(isApi && !apiModels.some((model) => model.id === slot.model));
  const check = $derived(currentVisionCheck(slot, availableHarnesses));
  const visionSlowWarning = $derived(check && check.elapsedMs > slot.budgetSec * 500);

  $effect(() => {
    draftName = slot.name;
    draftModel = slot.model;
    customModelMode = !modelChoices.includes(slot.model);
  });

  function commitName(): void {
    const clean = draftName.trim().slice(0, 24); // empty: the server names the bot after its model
    if (!invalidName && clean !== slot.name) {
      onUpdate({ name: clean });
    }
  }

  function commitModel(): void {
    const clean = draftModel.trim().slice(0, 120);
    if (clean && clean !== slot.model) {
      onUpdate({ model: clean });
    }
  }
</script>

<div class="bot-editor">
  {#if slot.disabledReason}
    <p class="slot-warn" role="status">{slot.disabledReason}</p>
  {/if}

  <div class="slot-row">
    <label class="slot-field">
      <span class="slot-label">Имя бота</span>
      <input
        type="text"
        class="field-input"
        maxlength={24}
        disabled={!isHost}
        aria-invalid={invalidName}
        bind:value={draftName}
        onblur={commitName}
        onkeydown={(e) => {
          if (e.key === 'Enter') commitName();
        }}
      />
    </label>

    {#if invalidName && isHost}<span class="slot-warn" role="status">{RU.join.invalidName}</span
      >{/if}
    <label class="slot-field toggle-field">
      <span class="slot-label">Участвует</span>
      <button
        type="button"
        class="btn"
        aria-pressed={slot.enabled}
        aria-describedby={!slot.enabled && enableBlocked ? seatId : undefined}
        disabled={!isHost || (!slot.enabled && (enableBlocked !== null || unavailableApi))}
        onclick={() => {
          onUpdate({ enabled: !slot.enabled });
        }}
      >
        {slot.enabled ? 'Включён' : 'Выключен'}
      </button>
    </label>
  </div>

  {#if !slot.enabled && enableBlocked}
    <p class="slot-warn" id={seatId} role="status">{enableBlocked}</p>
  {/if}

  <ParticipantColorPicker
    legend="Цвет фишки"
    label="Цвет бота"
    compact
    selected={slot.color}
    unavailable={slot.enabled ? usedColors : []}
    disabled={!isHost}
    onSelect={(color) => {
      onUpdate({ color });
    }}
  />

  {#if !slot.enabled}
    <small>Если цвет занят, для партии подберём другой. Выбранный цвет сохранится.</small>
  {:else if slot.preferredColor}
    <small role="status">
      Сохранённый цвет ({getParticipantColor(slot.preferredColor).labelRu}) занят. В этой партии у
      бота
      {getParticipantColor(slot.color).labelRu} цвет.
      {#if isHost}Чтобы сохранить его, нажмите на цвет с галочкой.{/if}
    </small>
  {/if}

  <div class="slot-row">
    <label class="slot-field">
      <span class="slot-label"
        >{isDetective
          ? RU.playStyle.brainHarness
          : showApi
            ? 'Харнесс (CLI или API)'
            : 'CLI-харнесс'}</span
      >
      <select
        class="field-select"
        disabled={!isHost || (isApi && isCheckingVision)}
        value={slot.harness}
        onchange={(e) => {
          onUpdate({ harness: e.currentTarget.value });
        }}
      >
        {#each availableHarnesses.filter((entry) => entry.id !== 'api') as h (h.id)}
          <option value={h.id} disabled={!h.available}>
            {h.id}{h.available ? '' : ` — недоступен (${h.reason ?? 'нет CLI'})`}
          </option>
        {/each}
        {#if showApi}
          <option value="api" disabled={!apiModels.length || isDetective}>
            {apiModels.length ? 'API' : 'API — недоступен'}
          </option>
        {/if}
      </select>
    </label>

    {#if !isApi}
      <div class="slot-field">
        <label class="slot-label" for="model-{slot.id}"
          >{isDetective ? RU.playStyle.brainModel : 'Модель'}</label
        >
        {#if modelChoices.length > 0 && !customModelMode}
          <select
            id="model-{slot.id}"
            class="field-select"
            disabled={!isHost}
            value={slot.model}
            onchange={(e) => {
              if (e.currentTarget.value === '__custom__') {
                customModelMode = true;
              } else {
                onUpdate({ model: e.currentTarget.value });
              }
            }}
          >
            {#each modelChoices as m (m)}
              <option value={m}>{m}</option>
            {/each}
            <option value="__custom__">Другая модель…</option>
          </select>
        {:else}
          <div class="custom-model-row">
            <input
              id="model-{slot.id}"
              type="text"
              class="field-input"
              disabled={!isHost}
              bind:value={draftModel}
              onblur={commitModel}
              onkeydown={(e) => {
                if (e.key === 'Enter') commitModel();
              }}
            />
            {#if modelChoices.length > 0}
              <button
                type="button"
                class="btn"
                disabled={!isHost}
                onclick={() => {
                  customModelMode = false;
                  if (modelChoices[0]) onUpdate({ model: modelChoices[0] });
                }}
              >
                Список
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  {#if isApi}
    <ApiBotPanel
      {slot}
      {availableHarnesses}
      models={apiModels}
      {isHost}
      {isCheckingVision}
      {visionToast}
      {onUpdate}
      {onCheckVision}
    />
  {/if}

  {#if slotHarnesses(slot).includes('agy')}
    <p class="slot-warn" role="note">{RU.lobby.agyPrivacyWarning}</p>
  {/if}

  <BotPlayStyle config={slot} {availableHarnesses} {roundDurationSec} {nmpz} {isHost} {onUpdate} />

  <div class="slot-group" role="group" aria-label="Уровень сложности бота">
    <span class="slot-label">Сложность ({PRESET_LABELS[slot.difficultyPreset]})</span>
    <div class="preset-btns">
      {#each ['novice', 'amateur', 'master'] as const as preset (preset)}
        <button
          type="button"
          class="btn"
          class:btn-primary={slot.difficultyPreset === preset}
          disabled={!isHost}
          onclick={() => {
            onApplyPreset(preset);
          }}
        >
          {PRESET_LABELS[preset]}
        </button>
      {/each}
    </div>
  </div>

  <div class="slot-row">
    {#if !isApi}
      <label class="slot-field">
        <span class="slot-label">{isDetective ? RU.playStyle.brainEffort : 'Усилия (effort)'}</span>
        <select
          class="field-select"
          disabled={!isHost}
          value={slot.effort}
          onchange={(e) => {
            onUpdate({ effort: e.currentTarget.value });
          }}
        >
          {#each ['low', 'medium', 'high'] as const as lvl (lvl)}
            <option value={lvl}>{EFFORT_LABELS[lvl]}</option>
          {/each}
        </select>
      </label>
    {/if}

    <label class="slot-field">
      <span class="slot-label">
        Лимит ходов: {slot.moveLimit === 0 ? RU.lobby.turnZeroLabel : slot.moveLimit}
      </span>
      <input
        type="number"
        class="field-input"
        min={0}
        max={20}
        disabled={!isHost}
        value={slot.moveLimit}
        onchange={(e) => {
          const val = Number.parseInt(e.currentTarget.value, 10);
          if (Number.isFinite(val)) onUpdate({ moveLimit: Math.max(0, Math.min(20, val)) });
        }}
      />
      <span class="slot-hint">{RU.lobby.turnHint}</span>
    </label>
  </div>

  <BotSlotAdvanced config={slot} {isHost} {onUpdate} />

  <div class="vision-row">
    {#if !isApi}
      <button
        type="button"
        class="btn"
        disabled={!isHost || isCheckingVision}
        onclick={onCheckVision}
      >
        {isCheckingVision ? RU.lobby.visionRunning : RU.lobby.visionBtn}
      </button>

      <span class="vision-status" style:visibility={isCheckingVision ? 'hidden' : null}>
        {#if visionToast}
          {visionToast.passed
            ? `ОК за ${formatSecondsOnly(visionToast.elapsedMs / 1000)}`
            : visionToast.message}
        {:else if !check}
          {RU.lobby.visionNotChecked}
        {:else if check.passed}
          Проверено: {formatSecondsOnly(check.elapsedMs / 1000)}
        {:else}
          {check.error ?? RU.lobby.visionNotChecked}
        {/if}
      </span>
    {/if}
    {#if onResetWins}<button
        type="button"
        class="btn"
        disabled={!isHost}
        aria-label={`Сбросить победы ${slot.name}`}
        onclick={onResetWins}>Сбросить победы</button
      >{/if}
    <button type="button" class="btn btn-danger" disabled={!isHost} onclick={onRemove}>
      {RU.lobby.removeBot}
    </button>
  </div>

  {#if visionSlowWarning && check}
    <p class="slot-warn" role="note">
      Проверка заняла {formatSecondsOnly(check.elapsedMs / 1000)} — больше половины бюджета ({slot.budgetSec}
      с). Увеличьте бюджет или выберите более быструю модель.
    </p>
  {/if}
</div>

<style>
  .bot-editor {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: var(--sp-3);
    border-top: 1px solid var(--line);
    background-color: var(--asphalt-900);
  }

  .custom-model-row {
    display: flex;
    gap: var(--sp-2);
  }

  .preset-btns {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-2);
  }

  .vision-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }

  .vision-status {
    flex: 1;
    font-size: 0.86rem;
    color: var(--paper-dim);
  }
</style>
