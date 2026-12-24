<script lang="ts">
  import type { ClientViewState, LobbySettingsPatch } from '$shared/protocol';
  import {
    DEFAULT_SCORE_TARGET,
    DEFAULT_STARTING_HEALTH,
    MAX_GOAL_VALUE,
    MAX_MATCH_ROUNDS,
    type WinCondition,
  } from '$shared/storage-schemas';
  import { RU } from '../i18n/ru';
  import { readLobbyNumber } from '../lib/lobby-number';

  interface Props {
    view: ClientViewState;
    canEdit: boolean;
    onUpdateLobby: (patch: LobbySettingsPatch) => void;
  }

  let { view, canEdit, onUpdateLobby }: Props = $props();

  const condition = $derived(view.winCondition ?? 'rounds');
  const fields = {
    rounds: { setting: 'rounds', label: RU.lobby.roundsLabel, id: 'rounds', max: MAX_MATCH_ROUNDS },
    score: {
      setting: 'scoreTarget',
      label: 'Цель (очки)',
      id: 'score-target',
      max: MAX_GOAL_VALUE,
    },
    damage: {
      setting: 'startingHealth',
      label: 'Начальное здоровье',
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
  <span>Условие победы</span>
  <select
    class="field-select"
    data-testid="win-condition"
    disabled={!canEdit}
    value={condition}
    onchange={(e) => {
      onUpdateLobby({ winCondition: e.currentTarget.value as WinCondition });
    }}
  >
    <option value="rounds">По количеству раундов</option>
    <option value="score">До достижения цели</option>
    <option value="damage">Последний выживший</option>
  </select>
</label>

{#if condition === 'score'}
  <p>
    Для победы нужно набрать не меньше указанного числа очков и закончить раунд единоличным лидером.
    При ничьей игра продолжается.
  </p>
{:else if condition === 'damage'}
  <p>
    Нужно минимум два игрока. ИИ тоже участвуют. Урон за раунд равен отставанию в очках от лучшего
    из выживших. Без здоровья можно играть за очки, но победить уже нельзя. Если покинуть комнату до
    конца матча, здоровье обнулится и не восстановится при возвращении. Закрытие вкладки сохраняет
    место.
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
