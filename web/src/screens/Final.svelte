<script lang="ts">
  import { resultText } from '../i18n/results';

  import { liveRound } from '../lib/country-bonus';
  import type { Snippet } from 'svelte';
  import { lobbyAppearance } from '$shared/avatar';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import Avatar from '../components/Avatar.svelte';
  import JournalReader from '../components/JournalReader.svelte';
  import { ReplayInspection } from '../lib/replay-inspection.svelte';
  import FinalReplay from '../components/FinalReplay.svelte';
  import FinalSummary from '../components/FinalSummary.svelte';
  import ResultsHeader from '../components/ResultsHeader.svelte';
  import { matchMaximum } from '../lib/team-score-scale';
  import MatchScores from '../components/MatchScores.svelte';
  import FinalMatrix from '../components/FinalMatrix.svelte';
  import { House } from '@lucide/svelte';
  import ResultsActions from '../components/ResultsActions.svelte';
  import { UI } from '../i18n/messages';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { matchWinners } from '../lib/match-results';
  import { buildReplayStandings, orderReplayEntries } from '../lib/replay-standings';

  interface Props {
    profileToken?: string;
    roomActions?: Snippet;
    view: ClientViewState;
    connected: boolean;
    actionState: 'idle' | 'pending' | 'failed';
    onEditProfile: (e: MouseEvent) => void;
    onResetBotWins: (id: string) => void;
    loadBotCard: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
    onPlayAgain: (gen: number) => void;
  }

  let {
    roomActions,
    view,
    profileToken,
    connected,
    actionState,
    onPlayAgain,
    onEditProfile,
    onResetBotWins,
    loadBotCard,
  }: Props = $props();

  const titleId = $props.id();
  const inspection = new ReplayInspection(titleId);
  let replay: { openRound: (n: number) => void } | undefined = $state();

  const fin = $derived.by(() => {
    const final = view.final;
    return final && { ...final, rounds: final.rounds.map((round) => liveRound(round, view)) };
  });
  const pending = $derived(actionState === 'pending');
  const inspectedRound = $derived(
    fin?.rounds.find((r) => r.roundNumber === inspection.opening?.roundNumber),
  );
  const me = $derived(view.players.find((p) => p.id === view.viewerId));
  const topWinners = $derived(fin ? matchWinners(fin) : []);
  const champion = $derived(
    topWinners.length === 1 && fin?.playedRounds ? topWinners[0] : undefined,
  );
  const appearance = $derived.by(() => {
    if (!champion) return undefined;
    const member = champion.isAi
      ? view.bots.find((b) => b.id === champion.id)
      : view.players.find((p) => p.id === champion.id);
    return member && lobbyAppearance(member, champion.isAi);
  });
  const viewerWon = $derived(
    (fin?.playedRounds ?? 0) > 0 && topWinners.some((w) => !w.isAi && w.id === view.viewerId),
  );
  const roundNums = $derived(
    fin ? Array.from({ length: fin.playedRounds }, (_, idx) => idx + 1) : [],
  );
  const replayStandings = $derived(
    buildReplayStandings(fin?.rounds ?? [], fin?.standings.map(({ id }) => id) ?? [], fin),
  );

  const bots = $derived(
    inspectedRound && fin
      ? inspection.bots(
          inspectedRound.entries,
          fin.standings,
          orderReplayEntries(
            inspectedRound.entries,
            replayStandings.get(inspectedRound.roundNumber),
          ),
        )
      : [],
  );
</script>

{#if fin}
  <ResultsHeader {profileToken} {roomActions} {view} {onEditProfile} />
  <main class="final-page">
    <FinalSummary {viewerWon} {fin} {roundNums} {replayStandings} {appearance} />
    {#if view.matchWriteError}
      <p class="warn-line" role="status">{UI.final.matchWriteErr}</p>
    {/if}
    {#if fin.standings.length && fin.playedRounds}
      <MatchScores
        standings={fin.standings}
        humanVsAi={fin.humanVsAi}
        maximum={matchMaximum(fin.playedRounds, view)}
      />
      <FinalMatrix
        {fin}
        {roundNums}
        {replayStandings}
        growth={view}
        onReplay={(rn: number) => {
          replay?.openRound(rn);
        }}
        onInspect={(button: HTMLButtonElement, roundNumber: number, botId: string) => {
          audioPlayer.cue('click');
          inspection.inspectCell(button, roundNumber, botId);
        }}
      />
    {/if}
    {#if inspection.opening && inspectedRound && bots.length}
      <JournalReader
        {...inspection.opening}
        country={inspectedRound.countryName}
        bots={bots.map((entry) => ({ kind: 'live' as const, entry }))}
        {loadBotCard}
        onClose={() => {
          if (inspection.opening?.source === 'matrix') audioPlayer.cue('click');
          inspection.close();
        }}
      />
    {/if}
    {#if fin.rounds.length > 0}
      <FinalReplay
        bind:this={replay}
        rounds={fin.rounds}
        standings={replayStandings}
        growth={view}
        {inspection}
      />
    {/if}

    <section class="panel profile-controls" aria-label={resultText.profile}>
      {#if me}
        <div class="profile-row">
          <Avatar name={me.name} colorId={me.color} wins6h={me.wins6h} />
          <span>{me.name}</span>
          <button type="button" class="btn" onclick={onEditProfile}>{resultText.editProfile}</button
          >
        </div>
      {/if}
      {#if view.viewerIsHost}{#each view.bots as bot (bot.id)}<button
            type="button"
            class="btn"
            aria-label={`${resultText.resetWins} ${bot.name}`}
            onclick={() => {
              onResetBotWins(bot.id);
            }}>{resultText.resetWins} {bot.name}</button
          >{/each}{/if}
    </section>
    <ResultsActions>
      <div class="buttons">
        <footer class="final-footer">
          <span class="failure" role="status">
            {#if actionState === 'failed'}{UI.results.actionFailed}{/if}
            {#if pending}<span class="sr-only">{UI.final.lobbyPending}</span>{/if}
          </span>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!connected || pending}
            aria-busy={pending}
            onclick={() => {
              onPlayAgain(view.gen);
            }}
            ><House size={18} aria-hidden="true" />{pending
              ? UI.final.lobbyPending
              : UI.final.backToLobby}</button
          >
        </footer>
      </div>
    </ResultsActions>
  </main>
{/if}

<style>
  .final-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
  }
  .final-footer button[aria-busy='true'] {
    cursor: progress;
    opacity: 1;
  }
  .failure {
    color: var(--signal);
  }

  .final-page {
    width: var(--page-width);
    margin: 0 auto;
    padding-top: var(--sp-6);
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
  }

  .buttons {
    justify-content: flex-end;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .failure:empty {
    display: none;
  }
  .profile-controls {
    padding: var(--sp-4);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
  }

  .profile-controls > .btn {
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  .profile-row {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
    overflow-wrap: anywhere;
  }

  .warn-line {
    margin: 0 auto;
    padding: 0.45rem 0.75rem;
    border: 1px solid var(--paint);
    border-radius: var(--radius-sm);
    font-size: 0.88rem;
  }

  @media (max-width: 540px) {
    .final-page {
      padding-top: var(--sp-3);
      gap: var(--sp-3);
    }
    .buttons :global(.btn) {
      padding-inline: var(--sp-2);
    }
    .buttons,
    .final-footer {
      gap: var(--sp-2);
    }
  }
</style>
