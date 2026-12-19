<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import { lobbyAppearance } from '$shared/avatar';
  import confetti from 'canvas-confetti';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import Avatar from '../components/Avatar.svelte';
  import FinalBotCard from '../components/FinalBotCard.svelte';
  import FinalReplay from '../components/FinalReplay.svelte';
  import StatisticsButton from '../components/StatisticsButton.svelte';
  import FinalSummary from '../components/FinalSummary.svelte';
  import ResultsHeader from '../components/ResultsHeader.svelte';
  import TeamScores from '../components/TeamScores.svelte';
  import FinalMatrix from '../components/FinalMatrix.svelte';
  import Statistics from './Statistics.svelte';
  import { House } from '@lucide/svelte';
  import ResultsActions from '../components/ResultsActions.svelte';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { RU } from '../i18n/ru';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { buildReplayStandings } from '../lib/replay-standings';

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
    onEndMatch: () => void;
  }

  let {
    roomActions,
    view,
    profileToken,
    connected,
    actionState,
    onPlayAgain,
    onEndMatch,
    onEditProfile,
    onResetBotWins,
    loadBotCard,
  }: Props = $props();

  let inspectedCard = $state<{ roundNumber: number; botId: string } | null>(null);
  let journal: HTMLElement | undefined = $state();
  let lastTriggerBtn = $state<HTMLButtonElement | null>(null);
  let confettiPlayed = false;
  let statsOpen = $state(false);
  let replay: { openRound: (n: number) => void } | undefined = $state();

  const fin = $derived(view.final);
  const pending = $derived(actionState === 'pending');
  const inspectedEntry = $derived(
    fin?.rounds
      .find((round) => round.roundNumber === inspectedCard?.roundNumber)
      ?.entries.find((entry) => entry.id === inspectedCard?.botId),
  );
  const me = $derived(view.players.find((p) => p.id === view.viewerId));
  const topWinners = $derived(fin ? fin.standings.filter((s) => s.rank === 1) : []);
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
    buildReplayStandings(fin?.rounds ?? [], fin?.standings.map(({ id }) => id) ?? []),
  );

  $effect(() => {
    if (viewerWon && !confettiPlayed && !prefersReducedMotion()) {
      confettiPlayed = true;
      try {
        void confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      } catch {
        // Ignore headless canvas context unavailability
      }
    }
  });

  function closeInspect(): void {
    audioPlayer.cue('click');
    inspectedCard = null;
    lastTriggerBtn?.focus();
    lastTriggerBtn = null;
  }

  $effect(() => {
    return attachGlobalKeys(() => ({
      onEscape: () => {
        if (inspectedCard) closeInspect();
      },
    }));
  });
</script>

{#if fin}
  <main class="final-page">
    <ResultsHeader {roomActions} {view} {onEditProfile} {onEndMatch} />
    <FinalSummary {fin} {roundNums} {replayStandings} {appearance} />
    {#if view.matchWriteError}
      <p class="warn-line" role="status">{RU.final.matchWriteErr}</p>
    {/if}
    {#if fin.standings.length && fin.playedRounds}
      <FinalMatrix
        {fin}
        {roundNums}
        {replayStandings}
        growth={view}
        onReplay={(rn: number) => {
          replay?.openRound(rn);
        }}
        onInspect={(button: HTMLButtonElement, roundNumber: number, botId: string) => {
          lastTriggerBtn = button;
          audioPlayer.cue('click');
          inspectedCard = { roundNumber, botId };
          void tick().then(() => {
            if (inspectedCard?.botId === botId) journal?.focus();
          });
        }}
      />
    {/if}
    {#if inspectedCard && inspectedEntry}
      <section
        tabindex="-1"
        bind:this={journal}
        aria-label={`Мысли бота в раунде ${inspectedCard.roundNumber}`}
      >
        <FinalBotCard
          entry={inspectedEntry}
          roundNumber={inspectedCard.roundNumber}
          {loadBotCard}
          onClose={closeInspect}
        />
      </section>
    {/if}
    {#if fin.humanVsAi.visible}<div class="teams panel">
        <TeamScores humans={fin.humanVsAi.humansTotal} ai={fin.humanVsAi.aiTotal} />
      </div>{/if}
    {#if statsOpen && profileToken}
      <Statistics
        {profileToken}
        backLabel="К итогам"
        onClose={() => {
          statsOpen = false;
        }}
      />
    {/if}
    {#if fin.rounds.length > 0}
      <FinalReplay
        bind:this={replay}
        rounds={fin.rounds}
        standings={replayStandings}
        growth={view}
        {loadBotCard}
      />
    {/if}

    <section class="panel profile-controls" aria-label="Профиль и победы ИИ">
      {#if me}
        <div class="profile-row">
          <Avatar name={me.name} colorId={me.color} wins6h={me.wins6h} />
          <span>{me.name}</span>
          <button type="button" class="btn" onclick={onEditProfile}>Изменить профиль</button>
        </div>
      {/if}
      {#if view.viewerIsHost}{#each view.bots as bot (bot.id)}<button
            type="button"
            class="btn"
            aria-label={`Сбросить победы ${bot.name}`}
            onclick={() => {
              onResetBotWins(bot.id);
            }}>Сбросить победы {bot.name}</button
          >{/each}{/if}
    </section>
    <ResultsActions>
      <div class="buttons">
        {#if profileToken}
          <StatisticsButton
            onclick={() => {
              statsOpen = true;
            }}
          />
        {/if}
        <footer class="final-footer">
          <span class="failure" role="status">
            {#if actionState === 'failed'}{RU.results.actionFailed}{/if}
            {#if pending}<span class="sr-only">{RU.final.lobbyPending}</span>{/if}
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
              ? RU.final.lobbyPending
              : RU.final.backToLobby}</button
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
    max-width: 1376px;
    margin: 0 auto;
    padding: 0 var(--sp-4);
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
  .teams {
    width: min(460px, 100%);
    padding: var(--sp-3) var(--sp-4);
  }
  .profile-controls {
    padding: var(--sp-4);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sp-2);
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

  @media (max-width: 920px) {
    .teams {
      width: 100%;
    }
  }
  @media (max-width: 540px) {
    .final-page {
      padding: 0 var(--sp-2);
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
