<script lang="ts">
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import { isDynamicGoal } from '$shared/match-goals';
  import { type GhostAction, ghostTitle, mapPatch } from '../lib/ghost';
  import GhostLobby from './GhostLobby.svelte';
  import DejavuFilters from './DejavuFilters.svelte';
  import { snapshotShortage } from '../lib/dejavu-availability';
  import { hasDejavuFilters } from '$shared/dejavu';
  import { canSelectMapRegion } from '$shared/map-availability';
  import {
    MAP_DESCRIPTIONS_RU,
    MAP_IDS,
    MAP_LABELS_RU,
    MAP_OPTION_NOTES_RU,
    type MapId,
  } from '$shared/maps';
  import { REPLY_LANGUAGES, replyLanguageSchema } from '$shared/reply-languages';
  import type { RegionId } from '$shared/region-ids';
  import { MAX_MATCH_ROUNDS, PUSH_SECONDS_MAX, PUSH_SECONDS_MIN } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
  import { accountRoomId } from '../lib/account-room';
  import { readLobbyNumber } from '../lib/lobby-number';
  import LobbyCameraRules from './LobbyCameraRules.svelte';
  import LobbyScoringRules from './LobbyScoringRules.svelte';
  import LobbyWinCondition from './LobbyWinCondition.svelte';
  import QuotaMetric from './QuotaMetric.svelte';
  import RegionPicker from './RegionPicker.svelte';

  interface Props {
    view: ClientViewState;
    minDurationSec: number;
    connected: boolean;
    onGhost: GhostAction;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
    onConfirmQuotaReset: () => void;
  }

  let { view, minDurationSec, connected, onGhost, onUpdateLobby, onConfirmQuotaReset }: Props =
    $props();

  const uid = $props.id();
  const canEdit = $derived(view.viewerIsHost && connected);
  const maxBlock = $derived(isDynamicGoal(view) ? MAX_MATCH_ROUNDS : view.totalRounds);
  const shortage = $derived(snapshotShortage(view));
  const blockedReasons = $derived(
    view.startBlockedReasons.filter(
      (reason) => reason !== view.quota.exceedsMessage && reason !== shortage,
    ),
  );

  function commitNumber(
    input: HTMLInputElement,
    setting: 'roundDurationSec' | 'aiWaitWindowSec' | 'pushSeconds' | 'pauseEveryRounds',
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
        value={view.ghostMode ? 'ghost' : view.map}
        onchange={(e) => {
          onUpdateLobby(mapPatch(e.currentTarget.value as MapId | 'ghost'));
        }}
      >
        {#each MAP_IDS as id (id)}
          {@const available = canSelectMapRegion(id, view.region)}
          <option value={id} disabled={!available && id !== view.map}>
            {MAP_LABELS_RU[id]}{available && id === view.map
              ? ''
              : `: ${available ? MAP_OPTION_NOTES_RU[id] : RU.lobby.mapEmptyInRegion}`}
          </option>
        {/each}
        <option value="ghost">{ghostTitle}</option>
      </select>
      <span class="hint" data-testid="map-description"
        >{view.ghostMode
          ? 'Сыграйте против записанных ответов на тех же панорамах с теми же правилами камеры и временем на раунд.'
          : MAP_DESCRIPTIONS_RU[view.map]}</span
      >
    </label>

    {#if view.ghostMode}
      <div class="field full-span"><GhostLobby {view} {connected} {onGhost} /></div>
    {/if}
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

    {#if view.map === 'dejavu'}
      <div class="field full-span">
        {#if !view.ghostMode}
          <DejavuFilters
            filters={view.dejavuFilters ?? {}}
            {canEdit}
            {onUpdateLobby}
            group={view.players.filter((p) => !p.isSpectator).length > 1}
          />
        {/if}
        <div aria-live="polite">
          {#if view.dejavuCount !== undefined}
            <div data-testid="dejavu-count">
              Общих панорам: {view.dejavuUnfilteredCount ?? view.dejavuCount}
            </div>
            {#if !view.ghostMode && hasDejavuFilters(view.dejavuFilters)}
              <div data-testid="dejavu-filtered-count">После фильтрации: {view.dejavuCount}</div>
            {/if}
            {#if shortage}<div class="err-msg" data-testid="dejavu-shortage">{shortage}</div>{/if}
          {/if}
        </div>
      </div>
    {/if}

    <LobbyWinCondition {view} {canEdit} {onUpdateLobby} />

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
        <option value={1}>До продолжения ведущим</option>
        <option value={0}>На 5 секунд</option>
        <option value={2} disabled={maxBlock < 2}>После блока раундов</option>
      </select>
    </label>
    {#if view.pauseEveryRounds > 1}
      <label class="field">
        <span class="lbl">Раундов в блоке</span>
        <input
          type="number"
          class="field-input"
          min={2}
          max={maxBlock}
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

    <LobbyCameraRules {view} {canEdit} {onUpdateLobby} />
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

      <label class="field full-span">
        <span class="lbl" lang="en">AI reply language</span>
        <select
          class="field-select"
          disabled={!canEdit}
          value={view.replyLanguage}
          onchange={(e) => {
            onUpdateLobby({ replyLanguage: replyLanguageSchema.parse(e.currentTarget.value) });
          }}
        >
          {#each REPLY_LANGUAGES as language (language.id)}
            <option value={language.id} lang={language.id} dir="auto">{language.nativeName}</option>
          {/each}
        </select>
      </label>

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
    display: block;
    margin: 0;
    color: var(--signal);
    font-size: 0.88rem;
  }
</style>
