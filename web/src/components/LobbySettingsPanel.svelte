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
  import {
    COUNTRY_MULTIPLIER_MIN,
    COUNTRY_SCORE_CAP_MAX,
    MAX_MATCH_ROUNDS,
    PUSH_SECONDS_MAX,
    PUSH_SECONDS_MIN,
  } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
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

  function commitNumber(
    input: HTMLInputElement,
    setting:
      | 'rounds'
      | 'roundDurationSec'
      | 'aiWaitWindowSec'
      | 'pushSeconds'
      | 'countryMultiplier'
      | 'countryScoreCap',
    current: number,
  ): void {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) {
      input.value = String(current);
      return;
    }
    const max = input.max === '' ? Infinity : Number(input.max);
    const numeric = setting === 'countryMultiplier' ? value : Math.trunc(value);
    const accepted = Math.max(Number(input.min), Math.min(max, numeric));
    input.value = String(accepted);
    onUpdateLobby({ [setting]: accepted });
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

    <label class="check-option full-span">
      <input
        type="checkbox"
        checked={view.moveEnabled}
        disabled={!canEdit}
        onchange={(e) => {
          onUpdateLobby({ moveEnabled: e.currentTarget.checked });
        }}
      />
      <span>{RU.lobby.moveLabel}</span>
    </label>
  </div>

  <details>
    <summary>Дополнительные правила</summary>
    <div class="settings-grid">
      <h3 class="full-span">Очки и рейтинг</h3>
      <label class="check-option full-span">
        <input
          type="checkbox"
          checked={view.countryBonusEnabled}
          disabled={!canEdit}
          onchange={(e) => {
            onUpdateLobby({ countryBonusEnabled: e.currentTarget.checked });
          }}
        />
        <span>{RU.lobby.countryBonusEnabled}</span>
      </label>

      {#if view.countryBonusEnabled}
        <label class="field">
          <span class="lbl">{RU.lobby.countryMultiplier}</span>
          <input
            type="number"
            class="field-input"
            min={COUNTRY_MULTIPLIER_MIN}
            step="any"
            disabled={!canEdit}
            value={view.countryMultiplier}
            onchange={(e) => {
              commitNumber(e.currentTarget, 'countryMultiplier', view.countryMultiplier);
            }}
          />
        </label>
        <label class="field">
          <span class="lbl">{RU.lobby.countryScoreCap}</span>
          <input
            type="number"
            class="field-input"
            min={0}
            max={COUNTRY_SCORE_CAP_MAX}
            disabled={!canEdit}
            value={view.countryScoreCap}
            onchange={(e) => {
              commitNumber(e.currentTarget, 'countryScoreCap', view.countryScoreCap);
            }}
          />
        </label>
        <p class="hint full-span">{RU.lobby.countryBonusHint}</p>
      {/if}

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
    </div>
    {#if view.quota.exceedsMessage}
      <p class="err-msg" role="alert">{view.quota.exceedsMessage}</p>
    {:else if view.quotaWarning}
      <p class="notice" role="status">{view.quotaWarning}</p>
    {/if}
    {#if view.quota.needsResetConfirm}
      <div class="notice" role="alert">
        <p>{RU.lobby.quotaResetPrompt}</p>
        {#if view.viewerIsHost}
          <button type="button" class="btn" disabled={!canEdit} onclick={onConfirmQuotaReset}>
            {RU.lobby.quotaResetAction}
          </button>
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
