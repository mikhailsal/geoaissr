<script lang="ts">
  import { ghostName } from '../lib/ghost';
  import { isDynamicGoal } from '$shared/match-goals';
  import type { ClientViewState } from '$shared/protocol';
  import { DEFAULT_SCORE_TARGET } from '$shared/storage-schemas';
  import { goalLabel } from '../lib/match-goal';
  import { formatPointsRu } from '../i18n/format';

  let { view }: { view: ClientViewState } = $props();
  const leader = $derived(view.results?.matchStandings?.find((row) => row.rank === 1));
  const alive = $derived(view.damage?.filter((seat) => seat.health > 0) ?? []);
  const survivor = $derived(alive.length === 1 ? alive[0] : undefined);
  const message = $derived.by(() => {
    if (view.settingsNotice && isDynamicGoal(view)) return view.settingsNotice;
    if (view.results?.pausedForInactivity && !view.goalReached) {
      return 'Три раунда без меток от игроков. Ведущий может продолжить игру.';
    }
    if (view.winCondition === 'damage') {
      if (!view.damage) return '';
      if (view.goalReached && survivor) {
        const ghost = view.ghosts?.find(({ id }) => id === survivor.id);
        if (ghost) return `Победитель: ${ghostName(ghost)}`;
        const name =
          view.results?.entries.find(({ id }) => id === survivor.id)?.name ??
          view.players.find(({ id }) => id === survivor.id)?.name ??
          view.bots.find(({ id }) => id === survivor.id)?.name;
        return name ? `Победитель: ${name}` : 'Остался один участник';
      }
      return `В борьбе за победу: ${alive.length} из ${view.damage.length}`;
    }
    if (view.winCondition !== 'score') return '';
    if (view.goalReached) {
      return leader
        ? `Победитель: ${ghostName(leader)} · ${formatPointsRu(leader.totalScore)}`
        : 'Цель достигнута';
    }
    if (leader && leader.totalScore >= (view.scoreTarget ?? DEFAULT_SCORE_TARGET)) {
      return 'У лидеров поровну — игра продолжается';
    }
    return '';
  });
</script>

{#if view.results?.block && goalLabel(view)}<p>{goalLabel(view)}</p>{/if}
{#if message}<p class:won={view.goalReached} role="status">{message}</p>{/if}

<style>
  p {
    margin: 0;
    font-size: var(--text-base);
    color: var(--paper-dim);
    overflow-wrap: anywhere;
  }
  .won {
    color: var(--paint);
    font-weight: 700;
    font-size: var(--text-base);
  }
</style>
