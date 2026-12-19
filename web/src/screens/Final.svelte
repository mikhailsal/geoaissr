<script lang="ts">
  import { tick } from 'svelte';
  import confetti from 'canvas-confetti';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import Avatar from '../components/Avatar.svelte';
  import FinalBotCard from '../components/FinalBotCard.svelte';
  import FinalReplay from '../components/FinalReplay.svelte';
  import HostMenu from '../components/HostMenu.svelte';
  import Leaderboard from '../components/Leaderboard.svelte';
  import ResultsBrand from '../components/ResultsBrand.svelte';
  import ResultsFigure from '../components/ResultsFigure.svelte';
  import TeamScores from '../components/TeamScores.svelte';
  import FinalMatrix from '../components/FinalMatrix.svelte';
  import Statistics from './Statistics.svelte';
  import { ChartNoAxesColumn, House } from '@lucide/svelte';
  import { formatPointsRu } from '../i18n/format';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { RU } from '../i18n/ru';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { buildReplayStandings } from '../lib/replay-standings';

  interface Props {
    profileToken?: string;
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
  const appearance = $derived(
    champion?.isAi
      ? view.bots.find((b) => b.id === champion.id)?.avatar
      : view.players.find((p) => p.id === champion?.id)?.avatar,
  );
  const bestHuman = $derived(fin?.standings.find((s) => !s.isAi) ?? null);
  const viewerWon = $derived(
    (fin?.playedRounds ?? 0) > 0 && topWinners.some((w) => !w.isAi && w.id === view.viewerId),
  );
  const roundNums = $derived(
    fin ? Array.from({ length: fin.playedRounds }, (_, idx) => idx + 1) : [],
  );
  const replayStandings = $derived(
    buildReplayStandings(fin?.rounds ?? [], fin?.standings.map(({ id }) => id) ?? []),
  );

  const headline = $derived.by(() => {
    if (!fin || fin.playedRounds === 0 || topWinners.length === 0) {
      return RU.final.emptyFinal;
    }
    if (topWinners.length > 1) {
      return RU.final.tieHeading(topWinners.map((w) => w.name));
    }
    const sole = topWinners[0];
    if (!sole) return RU.final.emptyFinal;
    return sole.isAi ? RU.final.winnerAi(sole.name) : RU.final.winnerHuman(sole.name);
  });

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
    <header class="top-bar">
      <ResultsBrand />
      <HostMenu
        onOpenProfile={onEditProfile}
        fakeMode={view.fakeMode}
        viewerIsHost={view.viewerIsHost}
        phase={view.phase}
        inviteUrl={view.tunnel.inviteUrl}
        roundNumber={view.roundNumber}
        totalRounds={view.totalRounds}
        {onEndMatch}
      />
    </header>

    <div class="overview" class:solo={!fin.standings.length || !fin.playedRounds}>
      <section class="panel hero">
        {#if champion}<div class="figure">
            <ResultsFigure player={champion} {appearance} />
          </div>{/if}
        <div class="winner">
          <h1>Итоги матча</h1>
          <h2 class="display-title winner-line">{headline}</h2>
          {#if fin.playedRounds && topWinners[0]}<strong
              >{formatPointsRu(topWinners[0].totalScore)}</strong
            >{/if}
          {#if topWinners.length === 1 && topWinners[0]?.isAi && bestHuman}
            <p class="sub-line">{RU.final.bestHuman(bestHuman.name)}</p>
          {/if}
          {#if fin.playedRounds > 0 && fin.playedRounds < fin.plannedRounds}
            <p class="sub-line">{RU.final.earlyFinish(fin.playedRounds, fin.plannedRounds)}</p>
          {/if}
        </div>
      </section>
      {#if fin.standings.length && fin.playedRounds}
        <Leaderboard standings={fin.standings} rounds={roundNums} places={replayStandings} />
      {/if}
    </div>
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
    <div class="actions">
      {#if fin.humanVsAi.visible}<div class="teams panel">
          <TeamScores humans={fin.humanVsAi.humansTotal} ai={fin.humanVsAi.aiTotal} />
        </div>{/if}
      <div class="buttons">
        {#if profileToken}
          <button
            class="btn"
            onclick={() => {
              statsOpen = true;
            }}><ChartNoAxesColumn size={18} aria-hidden="true" />Статистика</button
          >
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
    </div>
    {#if statsOpen && profileToken}
      <Statistics
        {profileToken}
        ownAvatar={me?.avatar}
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
    padding: var(--sp-4);
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
  }

  .top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    flex-wrap: wrap;
    background: var(--asphalt-800);
    border-bottom: 1px solid var(--line);
    padding: var(--sp-2) var(--sp-3);
  }
  .overview {
    display: grid;
    grid-template-columns: minmax(300px, 1fr) minmax(0, 2.25fr);
    gap: var(--sp-4);
  }
  .overview.solo {
    grid-template-columns: 1fr;
  }
  .hero {
    background: var(--asphalt-800) url('../assets/rooms/aurora.svg') center / cover;
    display: flex;
    flex-direction: column;
    justify-content: end;
    align-items: center;
    min-height: 290px;
    min-width: 0;
    overflow: hidden;
  }
  .figure {
    height: clamp(180px, 16vw, 240px);
    width: 180px;
  }
  .winner {
    width: 100%;
    background: var(--asphalt-800);
    padding: var(--sp-4);
    overflow-wrap: anywhere;
    display: grid;
    gap: var(--sp-1);
  }
  .winner strong {
    font: 650 var(--text-lg)/1.4 var(--font-display);
    color: var(--paint);
  }
  h1 {
    margin: 0;
    font: 500 var(--text-xs)/1.4 var(--font-ui);
    color: var(--paper-dim);
  }
  .buttons,
  .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-3);
  }
  .buttons {
    margin-left: auto;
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

  .winner-line {
    font-size: clamp(20px, 2vw, 26px);
    color: var(--paper);
  }

  .sub-line {
    margin: 0;
    color: var(--paper-dim);
  }

  .warn-line {
    margin: 0 auto;
    padding: 0.45rem 0.75rem;
    border: 1px solid var(--paint);
    border-radius: var(--radius-sm);
    font-size: 0.88rem;
  }

  @media (max-width: 920px) {
    .overview {
      grid-template-columns: minmax(0, 1fr);
    }
    .hero {
      flex-direction: row-reverse;
      justify-content: space-between;
      min-height: 160px;
      align-items: end;
    }
    .figure {
      height: 170px;
      width: 40%;
      flex-shrink: 0;
    }
    .winner {
      width: fit-content;
      max-width: 75%;
      border-top-right-radius: var(--radius-md);
    }
    .teams {
      width: 100%;
    }
  }
  @media (max-width: 540px) {
    .final-page {
      padding: var(--sp-2);
      gap: var(--sp-3);
    }
    .top-bar {
      padding-inline: var(--sp-1);
    }
    .winner {
      padding: var(--sp-3);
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
