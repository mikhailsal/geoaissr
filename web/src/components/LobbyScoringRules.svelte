<script lang="ts">
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import { MAX_ROUND_SCORE, applyRoundGrowth } from '$shared/score';
  import {
    COUNTRY_MULTIPLIER_MIN,
    COUNTRY_SCORE_CAP_MAX,
    ROUND_GROWTH_PERCENT_MAX,
    ROUND_GROWTH_PERCENT_MIN,
    ROUND_GROWTH_START_MIN,
    lastRoundGrowthStart,
  } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
  import { readLobbyNumber } from '../lib/lobby-number';

  interface Props {
    view: ClientViewState;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }

  let { view, canEdit, onUpdateLobby }: Props = $props();

  const lastStart = $derived(lastRoundGrowthStart(view.totalRounds));
  /** The start the host's last entry was moved down to; the warning lasts while it still holds. */
  let clampedStart = $state<number | null>(null);
  const startClamped = $derived(
    clampedStart === lastStart &&
      view.roundGrowthStartRound === lastStart &&
      lastStart === view.totalRounds,
  );

  // Renders cells of the parent's rules grid: the country bonus and the growth of later rounds.
  function commitNumber(
    input: HTMLInputElement,
    setting: 'countryMultiplier' | 'countryScoreCap' | 'roundGrowthPercent',
    current: number,
  ): void {
    const accepted = readLobbyNumber(input, current, setting !== 'countryMultiplier');
    if (accepted !== null) onUpdateLobby({ [setting]: accepted });
  }

  function commitGrowthStart(input: HTMLInputElement): void {
    const typed = Math.trunc(input.valueAsNumber);
    const accepted = readLobbyNumber(input, view.roundGrowthStartRound, true);
    if (accepted === null) return;
    clampedStart = typed > accepted ? accepted : null;
    onUpdateLobby({ roundGrowthStartRound: accepted });
  }
</script>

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
    data-testid="round-growth-toggle"
    checked={view.roundGrowthEnabled}
    disabled={!canEdit}
    onchange={(e) => {
      onUpdateLobby({ roundGrowthEnabled: e.currentTarget.checked });
    }}
  />
  <span>{RU.lobby.roundGrowthEnabled}</span>
</label>

{#if view.roundGrowthEnabled}
  <label class="field">
    <span class="lbl">{RU.lobby.roundGrowthPercent}</span>
    <input
      type="number"
      class="field-input"
      data-testid="round-growth-percent"
      min={ROUND_GROWTH_PERCENT_MIN}
      max={ROUND_GROWTH_PERCENT_MAX}
      disabled={!canEdit}
      value={view.roundGrowthPercent}
      onchange={(e) => {
        commitNumber(e.currentTarget, 'roundGrowthPercent', view.roundGrowthPercent);
      }}
    />
  </label>
  <label class="field">
    <span class="lbl">{RU.lobby.roundGrowthStartRound}</span>
    <input
      type="number"
      class="field-input"
      data-testid="round-growth-start"
      min={ROUND_GROWTH_START_MIN}
      max={lastStart}
      disabled={!canEdit}
      value={view.roundGrowthStartRound}
      onchange={(e) => {
        commitGrowthStart(e.currentTarget);
      }}
    />
  </label>
  {#if startClamped}
    <p class="hint warning full-span" role="status" data-testid="round-growth-start-warning">
      {RU.lobby.roundGrowthStartClamped(lastStart)}
    </p>
  {/if}
  <p class="hint full-span" data-testid="round-growth-hint">
    {RU.lobby.roundGrowthHint(
      view.roundGrowthPercent,
      view.roundGrowthStartRound,
      view.totalRounds,
      applyRoundGrowth(MAX_ROUND_SCORE, view.totalRounds, view),
    )}
  </p>
{/if}

<style>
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

  .hint.warning {
    color: var(--paint);
  }
</style>
