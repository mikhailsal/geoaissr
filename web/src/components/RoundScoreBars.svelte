<script lang="ts">
  import { roundScoreMaximum } from '$shared/score';
  import type { ClientViewState } from '$shared/protocol';
  import { matchMaximum } from '../lib/team-score-scale';
  import PlayerScores from './PlayerScores.svelte';

  let {
    view,
    revealCount,
    cumulative,
  }: { view: ClientViewState; revealCount: number; cumulative: boolean } = $props();
  const results = $derived(view.results);
  const maximum = $derived(
    cumulative ? matchMaximum(view.roundNumber, view) : roundScoreMaximum(view),
  );
  const players = $derived.by(() => {
    if (!results) return [];
    if (!cumulative)
      return results.entries.map(({ id, name, color, roundScore, isGhost }) => ({
        id,
        name,
        isGhost,
        color,
        totalScore: roundScore,
      }));
    return (results.matchStandings ?? []).flatMap((row) => {
      const player =
        results.entries.find((p) => p.id === row.id) ??
        view.players.find((p) => p.id === row.id) ??
        view.bots.find((p) => p.id === row.id);
      return player ? [{ ...row, color: player.color }] : [];
    });
  });
</script>

{#if results && results.entries.length > 0 && (cumulative || revealCount >= results.entries.length)}
  {@const teams = results.humanVsAi}
  {@const scope = cumulative ? 'match' : 'round'}
  {#if teams.visible || !results.entries.some((entry) => entry.isAi)}
    <PlayerScores
      {scope}
      {maximum}
      {players}
      compact
      teams={teams.visible
        ? {
            humans: cumulative ? teams.humansTotal : teams.humansRound,
            ai: cumulative ? teams.aiTotal : teams.aiRound,
          }
        : undefined}
    />
  {/if}
{/if}
