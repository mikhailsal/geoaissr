<script lang="ts">
  import { rules } from '../i18n/lobby';
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import { isDynamicGoal } from '$shared/match-goals';
  import { MAX_ROUND_SCORE, applyRoundGrowth } from '$shared/score';
  import {
    MAX_MATCH_ROUNDS,
    COUNTRY_MULTIPLIER_MIN,
    COUNTRY_SCORE_CAP_MAX,
    ROUND_GROWTH_PERCENT_MAX,
    ROUND_GROWTH_PERCENT_MIN,
    ROUND_GROWTH_START_MIN,
    lastRoundGrowthStart,
  } from '$shared/storage-schemas';
  import { UI } from '../i18n/messages';
  import { readGrowthStart, readLobbyNumber } from '../lib/lobby-number';

  interface Props {
    view: ClientViewState;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }

  let { view, canEdit, onUpdateLobby }: Props = $props();

  const dynamic = $derived(isDynamicGoal(view));
  const lastStart = $derived(dynamic ? MAX_MATCH_ROUNDS : lastRoundGrowthStart(view.totalRounds));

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
    const start = readGrowthStart(input, view.roundGrowthStartRound);
    if (start !== null) onUpdateLobby({ roundGrowthStartRound: start });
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
  <span>{UI.lobby.countryBonusEnabled}</span>
</label>

{#if view.countryBonusEnabled}
  <label class="field">
    <span class="lbl">{UI.lobby.countryMultiplier}</span>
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
    <span class="lbl">{UI.lobby.countryScoreCap}</span>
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
  <p class="hint full-span">{UI.lobby.countryBonusHint}</p>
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
  <span>{dynamic ? rules.growth : UI.lobby.roundGrowthEnabled}</span>
</label>

{#if view.roundGrowthEnabled}
  <label class="field">
    <span class="lbl">{UI.lobby.roundGrowthPercent}</span>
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
    <span class="lbl">{UI.lobby.roundGrowthStartRound}</span>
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
  <p class="hint full-span" data-testid="round-growth-hint">
    {#if dynamic}
      {rules.growthHint(view.roundGrowthStartRound, view.roundGrowthPercent, MAX_MATCH_ROUNDS)}
    {:else}
      {UI.lobby.roundGrowthHint(
        view.roundGrowthPercent,
        view.roundGrowthStartRound,
        view.totalRounds,
        applyRoundGrowth(MAX_ROUND_SCORE, view.totalRounds, view),
      )}
    {/if}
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
</style>
