<script lang="ts">
  import { rules } from '../i18n/lobby';
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import {
    DEFAULT_SCORE_TARGET,
    DEFAULT_STARTING_HEALTH,
    MAX_GOAL_VALUE,
    MAX_MATCH_ROUNDS,
    type WinCondition,
  } from '$shared/storage-schemas';
  import { UI } from '../i18n/messages';
  import { readLobbyNumber } from '../lib/lobby-number';

  interface Props {
    view: ClientViewState;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }

  let { view, canEdit, onUpdateLobby }: Props = $props();

  const condition = $derived(view.winCondition ?? 'rounds');
  const fields = {
    rounds: { setting: 'rounds', label: UI.lobby.roundsLabel, id: 'rounds', max: MAX_MATCH_ROUNDS },
    score: {
      setting: 'scoreTarget',
      label: rules.target,
      id: 'score-target',
      max: MAX_GOAL_VALUE,
    },
    damage: {
      setting: 'startingHealth',
      label: rules.health,
      id: 'starting-health',
      max: MAX_GOAL_VALUE,
    },
  } as const;
  const field = $derived(fields[condition]);
  const current = $derived(
    {
      rounds: view.totalRounds,
      score: view.scoreTarget ?? DEFAULT_SCORE_TARGET,
      damage: view.startingHealth ?? DEFAULT_STARTING_HEALTH,
    }[condition],
  );
</script>

<label class="selector">
  <span>{rules.win}</span>
  <select
    class="field-select"
    data-testid="win-condition"
    disabled={!canEdit}
    value={condition}
    onchange={(e) => {
      onUpdateLobby({ winCondition: e.currentTarget.value as WinCondition });
    }}
  >
    <option value="rounds">{rules.rounds}</option>
    <option value="score">{rules.score}</option>
    <option value="damage">{rules.damage}</option>
  </select>
</label>

{#if condition === 'score'}
  <p>
    {rules.scoreHint}
  </p>
{:else if condition === 'damage'}
  <p>
    {rules.damageHint}
  </p>
{/if}

<!-- Never reuse an uncommitted number draft for a different rule. -->
{#key condition}
  <label>
    <span>{field.label}</span>
    <input
      type="number"
      class="field-input"
      data-testid={field.id}
      min={1}
      max={field.max}
      disabled={!canEdit}
      value={current}
      onchange={(e) => {
        const accepted = readLobbyNumber(e.currentTarget, current, true);
        if (accepted !== null && canEdit) onUpdateLobby({ [field.setting]: accepted });
      }}
    />
  </label>
{/key}

<style>
  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .selector,
  p {
    grid-column: 1 / -1;
  }
  span,
  p {
    margin: 0;
    color: var(--paper-dim);
  }
  span {
    font-size: var(--text-xs);
  }
  p {
    font-size: var(--text-base);
  }
</style>
