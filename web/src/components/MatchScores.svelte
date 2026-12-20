<script lang="ts">
  import type { ClientViewState, FinalEntryView } from '$shared/protocol';
  import PlayerScores from './PlayerScores.svelte';

  let {
    standings,
    humanVsAi,
    maximum,
    scope = 'match',
  }: {
    standings: Pick<FinalEntryView, 'id' | 'color' | 'name' | 'totalScore' | 'isAi'>[];
    humanVsAi: NonNullable<ClientViewState['final']>['humanVsAi'];
    maximum: number;
    scope?: 'match' | 'archive';
  } = $props();
  const playersOnly = $derived(standings.length > 0 && standings.every((player) => !player.isAi));
</script>

{#if maximum > 0 && (humanVsAi.visible || playersOnly)}
  <div class="panel">
    <PlayerScores
      {scope}
      {maximum}
      players={standings}
      teams={humanVsAi.visible
        ? { humans: humanVsAi.humansTotal, ai: humanVsAi.aiTotal }
        : undefined}
    />
  </div>
{/if}

<style>
  .panel {
    min-width: 0;
    padding: var(--sp-3) var(--sp-4);
  }
</style>
