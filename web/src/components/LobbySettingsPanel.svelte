<script lang="ts">
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import { isMapAvailable } from '$shared/map-availability';
  import {
    MAP_DESCRIPTIONS_RU,
    MAP_IDS,
    MAP_LABELS_RU,
    MAP_OPTION_NOTES_RU,
    type MapId,
  } from '$shared/maps';
  import type { RegionId } from '$shared/region-ids';
  import { MAX_MATCH_ROUNDS, PUSH_SECONDS_MAX, PUSH_SECONDS_MIN } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
  import { accountRoomId } from '../lib/account-room';
  import { readLobbyNumber } from '../lib/lobby-number';
  import LobbyScoringRules from './LobbyScoringRules.svelte';
  import QuotaMetric from './QuotaMetric.svelte';
  import RegionPicker from './RegionPicker.svelte';

  interface Props {
    view: ClientViewState;
    minDurationSec: number;
    connected: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
    onConfirmQuotaReset: () => void;
  }

  let { view, minDurationSec, connected, onUpdateLobby, onConfirmQuotaReset }: Props = $props();

  const uid = $props.id();
  const canEdit = $derived(view.viewerIsHost && connected);
  const blockedReasons = $derived(
    view.startBlockedReasons.filter((reason) => reason !== view.quota.exceedsMessage),
  );

  const cameraModes = [
    { id: 'moving', label: RU.lobby.cameraMoving, nmpz: false, moveEnabled: true },
    { id: 'stationary', label: RU.lobby.cameraStationary, nmpz: false, moveEnabled: false },
    { id: 'nmpz', label: RU.lobby.cameraNmpz, nmpz: true, moveEnabled: false },
    { id: 'blink', label: RU.lobby.cameraBlink, nmpz: false, moveEnabled: true },
  ] as const;
  const cameraMode = $derived(
    view.blinkSeconds !== undefined
      ? 'blink'
      : view.nmpz
        ? 'nmpz'
        : view.moveEnabled
          ? 'moving'
          : 'stationary',
  );

  function commitNumber(
    input: HTMLInputElement,
    setting:
      | 'blinkSeconds'
      | 'rounds'
      | 'roundDurationSec'
      | 'aiWaitWindowSec'
      | 'pushSeconds'
      | 'pauseEveryRounds',
    current: number,
  ): void {
    const accepted = readLobbyNumber(input, current, true);
    if (accepted !== null) onUpdateLobby({ [setting]: accepted });
  }
</script>

<section class="settings">
  <p class="hint">
    {view.viewerIsHost ? 'Изменения применяются сразу' : 'Правила меняет хост'}
  </p>
  {#if view.viewerIsHost && !connected}
    <p class="notice" role="status">Настройки доступны после восстановления связи</p>
  {/if}
  {#if view.fakeMode}<p class="hint">{RU.fakeModeBadge}</p>{/if}
  {#if view.tunnel.mode === 'local'}
    <p class="hint" role="note">{RU.connection.localOnly}</p>
  {/if}
  {#if view.viewerIsHost && blockedReasons.length}
    <ul class="blocked-list" aria-label="Почему нельзя начать">
      {#each blockedReasons as reason (reason)}
        <li>{reason}</li>
      {/each}
    </ul>
  {/if}
  {#if view.settingsNotice}
    <p class="notice" role="status">{view.settingsNotice}</p>
  {/if}
  {#if view.quota.needsResetConfirm || view.quota.exceedsMessage}
    {@render quota()}
  {/if}

  <div class="settings-grid">
    <label class="field full-span">
      <span class="lbl">{RU.lobby.mapLabel}</span>
      <select
        class="field-select"
        data-testid="map-select"
        disabled={!canEdit}
        value={view.map}
        onchange={(e) => {
          onUpdateLobby({ map: e.currentTarget.value as MapId });
        }}
      >
        {#each MAP_IDS as id (id)}
          {@const available = isMapAvailable(id, view.region)}
          <option value={id} disabled={!available && id !== view.map}>
            {MAP_LABELS_RU[id]}{available && id === view.map
              ? ''
              : `: ${available ? MAP_OPTION_NOTES_RU[id] : RU.lobby.mapEmptyInRegion}`}
          </option>
        {/each}
      </select>
      <span class="hint" data-testid="map-description">{MAP_DESCRIPTIONS_RU[view.map]}</span>
    </label>

    <div class="field full-span">
      <span class="lbl" id={`${uid}-region`}>{RU.lobby.regionLabel}</span>
      <RegionPicker
        map={view.map}
        region={view.region}
        disabled={!canEdit}
        labelledBy={`${uid}-region`}
        onPick={(region: RegionId) => {
          onUpdateLobby({ region });
        }}
      />
    </div>

    <label class="field">
      <span class="lbl">{RU.lobby.roundsLabel}</span>
      <input
        type="number"
        class="field-input"
        min={1}
        max={MAX_MATCH_ROUNDS}
        disabled={!canEdit}
        value={view.totalRounds}
        onchange={(e) => {
          commitNumber(e.currentTarget, 'rounds', view.totalRounds);
        }}
      />
    </label>

    <label class="field">
      <span class="lbl">Пауза между раундами</span>
      <select
        class="field-select"
        disabled={!canEdit}
        value={Math.min(2, view.pauseEveryRounds)}
        onchange={(e) => {
          onUpdateLobby({ pauseEveryRounds: Number(e.currentTarget.value) });
        }}
      >
        <option value={1}>После каждого раунда</option>
        <option value={0}>Автоматически, через 5 секунд</option>
        <option value={2} disabled={view.totalRounds < 2}>После блока раундов</option>
      </select>
    </label>
    {#if view.pauseEveryRounds > 1}
      <label class="field">
        <span class="lbl">Раундов в блоке</span>
        <input
          type="number"
          class="field-input"
          min={2}
          max={view.totalRounds}
          disabled={!canEdit}
          value={view.pauseEveryRounds}
          onchange={(e) => {
            commitNumber(e.currentTarget, 'pauseEveryRounds', view.pauseEveryRounds);
          }}
        />
      </label>
    {/if}

    <label class="field">
      <span class="lbl">{RU.lobby.durationLabel}</span>
      <input
        type="number"
        class="field-input"
        min={minDurationSec}
        max={600}
        step={15}
        disabled={!canEdit}
        value={view.roundDurationSec}
        onchange={(e) => {
          commitNumber(e.currentTarget, 'roundDurationSec', view.roundDurationSec);
        }}
      />
    </label>

    <fieldset
      class="camera-modes full-span"
      disabled={!canEdit}
      aria-describedby={`${uid}-camera-hint`}
    >
      <legend class="lbl">{RU.lobby.cameraMode}</legend>
      <div class="camera-options">
        {#each cameraModes as mode (mode.id)}
          <label class="check-option">
            <input
              type="radio"
              name={`${uid}-camera-mode`}
              value={mode.id}
              checked={cameraMode === mode.id}
              onchange={() => {
                onUpdateLobby({
                  blink: mode.id === 'blink',
                  nmpz: mode.nmpz,
                  moveEnabled: mode.moveEnabled,
                });
              }}
            />
            <span>{mode.label}</span>
          </label>
        {/each}
      </div>
      <p class="hint" id={`${uid}-camera-hint`}>
        {cameraMode === 'blink'
          ? RU.lobby.cameraBlinkHint
          : cameraMode === 'nmpz'
            ? RU.lobby.cameraNmpzHint
            : cameraMode === 'stationary'
              ? RU.lobby.cameraStationaryHint
              : RU.lobby.cameraMovingHint}
      </p>
      {#if view.blinkSeconds !== undefined}
        {@const seconds = view.blinkSeconds}
        <label class="field blink-time">
          <span class="lbl">{RU.lobby.blinkSeconds}</span>
          <input
            type="number"
            class="field-input"
            min={1}
            max={view.roundDurationSec - 1}
            value={seconds}
            onchange={(e) => {
              commitNumber(e.currentTarget, 'blinkSeconds', seconds);
            }}
          />
        </label>
      {/if}
    </fieldset>
  </div>

  <details>
    <summary>Дополнительные правила</summary>
    <div class="settings-grid">
      <h3 class="full-span">Очки и рейтинг</h3>
      <LobbyScoringRules {view} {canEdit} {onUpdateLobby} />

      <label class="check-option full-span">
        <input
          type="checkbox"
          checked={view.showMatchStandings}
          disabled={!canEdit}
          onchange={(e) => {
            onUpdateLobby({ showMatchStandings: e.currentTarget.checked });
          }}
        />
        <span>{RU.lobby.showMatchStandings}</span>
      </label>

      <h3 class="full-span">Завершение раунда</h3>
      <label class="check-option full-span">
        <input
          type="checkbox"
          checked={view.pushEnabled}
          disabled={!canEdit}
          onchange={(e) => {
            onUpdateLobby({ pushEnabled: e.currentTarget.checked });
          }}
        />
        <span>{RU.lobby.pushEnabled}</span>
      </label>

      {#if view.pushEnabled}
        <label class="field full-span">
          <span class="lbl">{RU.lobby.pushSecondsLabel}</span>
          <input
            type="number"
            class="field-input"
            min={PUSH_SECONDS_MIN}
            max={PUSH_SECONDS_MAX}
            disabled={!canEdit}
            value={view.pushSeconds}
            onchange={(e) => {
              commitNumber(e.currentTarget, 'pushSeconds', view.pushSeconds);
            }}
          />
          <span class="hint">{RU.lobby.pushSecondsHint}</span>
        </label>

        <label class="check-option full-span">
          <input
            type="checkbox"
            checked={view.allowBotPush}
            disabled={!canEdit}
            onchange={(e) => {
              onUpdateLobby({ allowBotPush: e.currentTarget.checked });
            }}
          />
          <span>{RU.lobby.allowBotPush}</span>
        </label>
      {/if}

      {#if view.bots.some((b) => b.enabled)}
        <label class="field full-span">
          <span class="lbl">{RU.lobby.waitWindowLabel}</span>
          <input
            type="number"
            class="field-input"
            min={0}
            max={120}
            disabled={!canEdit}
            value={view.aiWaitWindowSec}
            onchange={(e) => {
              commitNumber(e.currentTarget, 'aiWaitWindowSec', view.aiWaitWindowSec);
            }}
          />
          <span class="hint"
            >{view.pushEnabled
              ? RU.lobby.pushedWaitWindowHint(view.pushSeconds)
              : RU.lobby.waitWindowHint}</span
          >
        </label>
      {/if}
    </div>
  </details>

  {#if !view.quota.needsResetConfirm && !view.quota.exceedsMessage}
    {@render quota()}
  {/if}
</section>

{#snippet quota()}
  <div class="quota-box">
    <span class="lbl">Квота за месяц</span>
    <div class="quota-lines">
      <QuotaMetric kind="static" metric={view.quota.metrics.static} />
      <QuotaMetric kind="pano" metric={view.quota.metrics.pano} />
      <QuotaMetric kind="map" metric={view.quota.metrics.map} />
      {#if view.nmpz && view.quota.metrics.tiles}
        <QuotaMetric kind="tiles" metric={view.quota.metrics.tiles} />
      {/if}
    </div>
    {#if view.quota.exceedsMessage}
      <p class="err-msg" role="alert">{view.quota.exceedsMessage}</p>
    {:else if view.quotaWarning}
      <p class="notice" role="status">{view.quotaWarning}</p>
    {/if}
    {#if view.quota.needsResetConfirm}
      <div class="notice" role="alert">
        {#if accountRoomId()}
          <p>Только владелец сервера может подтвердить сброс общей квоты в списке комнат.</p>
        {:else if view.viewerIsHost}
          <p>{RU.lobby.quotaResetPrompt}</p>
          <button type="button" class="btn" disabled={!canEdit} onclick={onConfirmQuotaReset}>
            {RU.lobby.quotaResetAction}
          </button>
        {:else}
          <p>{RU.lobby.quotaResetPrompt}</p>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sp-3);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .camera-modes {
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .blink-time {
    margin-top: var(--sp-2);
  }

  .camera-options {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--sp-4);
  }

  .check-option {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: var(--control-h);
  }

  .check-option input {
    accent-color: var(--paint);
  }

  .full-span {
    grid-column: 1 / -1;
  }

  .lbl,
  .hint {
    font-size: 0.85rem;
    color: var(--paper-dim);
    margin: 0;
  }

  .notice {
    padding: var(--sp-3);
    border-radius: var(--radius-sm);
    border: 1px solid var(--paint);
    background-color: var(--asphalt-900);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
    flex-wrap: wrap;
    margin: 0;
  }

  .quota-box {
    padding: var(--sp-3);
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    background-color: var(--asphalt-900);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
  }

  .quota-lines {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-3);
    font-size: 0.88rem;
  }

  details {
    border-top: 1px solid var(--line);
  }

  details .settings-grid {
    padding-bottom: var(--sp-2);
  }

  summary {
    align-content: center;
    min-height: var(--control-h);
    cursor: pointer;
    font-weight: 650;
  }

  summary:focus-visible {
    outline: 2px solid var(--paint);
    outline-offset: 2px;
  }

  h3 {
    margin: var(--sp-2) 0 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }

  .blocked-list {
    margin: 0;
    padding-left: 1.2rem;
    color: var(--signal);
    font-size: 0.88rem;
  }

  .err-msg {
    margin: 0;
    color: var(--signal);
    font-size: 0.88rem;
  }
</style>
