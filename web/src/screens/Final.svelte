<script lang="ts">
  import confetti from 'canvas-confetti';
  import type { ClientViewState, RoundResultEntryView } from '$shared/protocol';
  import Avatar from '../components/Avatar.svelte';
  import FinalBotCard from '../components/FinalBotCard.svelte';
  import FinalReplay from '../components/FinalReplay.svelte';
  import HostMenu from '../components/HostMenu.svelte';
  import Leaderboard from '../components/Leaderboard.svelte';
  import ReplayPlace from '../components/ReplayPlace.svelte';
  import ReplayScore from '../components/ReplayScore.svelte';
  import VersionMeter from '../components/VersionMeter.svelte';
  import { formatNumberRu } from '../i18n/format';
  import { attachGlobalKeys, prefersReducedMotion } from '../lib/keys';
  import { RU } from '../i18n/ru';
  import { audioPlayer } from '../lib/audio-settings.svelte';
  import { buildReplayStandings } from '../lib/replay-standings';

  interface Props {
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
    connected,
    actionState,
    onPlayAgain,
    onEndMatch,
    onEditProfile,
    onResetBotWins,
    loadBotCard,
  }: Props = $props();

  let inspectedCard = $state<{ roundNumber: number; botId: string } | null>(null);
  let lastTriggerBtn = $state<HTMLButtonElement | null>(null);
  let confettiPlayed = false;

  const fin = $derived(view.final);
  const pending = $derived(actionState === 'pending');
  const inspectedEntry = $derived(
    fin?.rounds
      .find((round) => round.roundNumber === inspectedCard?.roundNumber)
      ?.entries.find((entry) => entry.id === inspectedCard?.botId),
  );
  const me = $derived(view.players.find((p) => p.id === view.viewerId));
  const topWinners = $derived(fin ? fin.standings.filter((s) => s.rank === 1) : []);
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
      <div>
        <h1 class="display-title brand">{RU.appName}</h1>
        <VersionMeter />
      </div>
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

    <section class="panel hero">
      <h2 class="display-title winner-line">{headline}</h2>
      {#if topWinners.length === 1 && topWinners[0]?.isAi && bestHuman}
        <p class="sub-line">{RU.final.bestHuman(bestHuman.name)}</p>
      {/if}
      {#if fin.playedRounds > 0 && fin.playedRounds < fin.plannedRounds}
        <p class="sub-line">{RU.final.earlyFinish(fin.playedRounds, fin.plannedRounds)}</p>
      {/if}
      {#if fin.humanVsAi.visible}
        <p class="hva-total">
          Люди · ИИ за партию:
          <strong
            >{formatNumberRu(fin.humanVsAi.humansTotal)} : {formatNumberRu(
              fin.humanVsAi.aiTotal,
            )}</strong
          >
        </p>
      {/if}
      {#if view.matchWriteError}
        <p class="warn-line" role="status">{RU.final.matchWriteErr}</p>
      {/if}
    </section>

    {#if fin.standings.length > 0 && fin.playedRounds > 0}
      <Leaderboard standings={fin.standings} />

      <section class="panel matrix-wrap" aria-label="Очки по раундам">
        <header class="matrix-heading">
          <h2>Очки по раундам</h2>
          <p>Счёт после раунда · + за раунд</p>
        </header>
        <div class="table-scroll">
          <table class="rounds-matrix">
            <thead>
              <tr>
                <th scope="col" class="sticky-col">Участник</th>
                {#each roundNums as rn (rn)}
                  <th scope="col" aria-label={`Раунд ${rn}`}>Р{rn}</th>
                {/each}
                <th scope="col">Итого</th>
              </tr>
            </thead>
            <tbody>
              {#each fin.standings as row (row.id)}
                <tr class:ready-row={readyIds.includes(row.id)}>
                  <td class="sticky-col">
                    <div class="who">
                      <span class="rk">#{row.rank}</span>
                      <Avatar
                        wins6h={row.wins6h}
                        name={row.name}
                        colorId={row.color}
                        isAi={row.isAi}
                        size="sm"
                      />
                      <span class="participant-name">{row.name}</span>
                    </div>
                  </td>
                  {#each roundNums as rn (rn)}
                    {@const cell = row.perRound.find((pr) => pr.roundNumber === rn)}
                    {@const standing = replayStandings.get(rn)?.get(row.id)}
                    {#snippet score()}
                      <ReplayScore total={standing?.totalScore} earned={cell?.score ?? undefined} />
                      <ReplayPlace {standing} />
                    {/snippet}
                    <td>
                      {#if row.isAi && cell?.played && cell.score !== null}
                        <button
                          type="button"
                          class="cell-btn"
                          title="Открыть мысли бота в этом раунде"
                          onclick={(e) => {
                            lastTriggerBtn = e.currentTarget;
                            audioPlayer.cue('click');
                            inspectedCard = { roundNumber: rn, botId: row.id };
                          }}
                        >
                          {@render score()}
                        </button>
                      {:else}
                        <div class="cell-static">{@render score()}</div>
                      {/if}
                    </td>
                  {/each}
                  <td><strong>{formatNumberRu(row.totalScore)}</strong></td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}

    {#if fin.rounds.length > 0}
      <FinalReplay rounds={fin.rounds} standings={replayStandings} growth={view} {loadBotCard} />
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

    {#if inspectedCard && inspectedEntry}
      <section aria-label={`Мысли бота в раунде ${inspectedCard.roundNumber}`}>
        <FinalBotCard
          entry={inspectedEntry}
          roundNumber={inspectedCard.roundNumber}
          {loadBotCard}
          onClose={closeInspect}
        />
      </section>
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
        onclick={() => onPlayAgain(view.gen)}
        >{pending ? RU.final.lobbyPending : RU.final.backToLobby}</button
      >
    </footer>
  </main>
{/if}

<style>
  .final-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    padding-top: var(--sp-2);
    border-top: 1px solid var(--line);
  }
  .final-footer button[aria-busy='true'] {
    cursor: progress;
    opacity: 1;
  }
  .failure {
    color: var(--signal);
  }

  .final-page {
    max-width: 1080px;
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
  }

  .brand {
    font-size: 1.75rem;
    color: var(--paint);
  }

  .hero {
    padding: var(--sp-4);
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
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
    font-size: 1.7rem;
    color: var(--paper);
  }

  .sub-line,
  .hva-total {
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

  .matrix-wrap {
    padding: var(--sp-3);
    --replay-score-size: var(--text-base);
  }

  .matrix-heading {
    padding: var(--sp-1) var(--sp-2) var(--sp-2);
  }

  .matrix-heading h2 {
    margin: 0;
    font: 650 var(--text-lg) / 1.3 var(--font-display);
  }

  .matrix-heading p {
    margin: var(--sp-1) 0 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }

  .table-scroll {
    overflow-x: auto;
  }

  .rounds-matrix {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
  }

  .rounds-matrix th,
  .rounds-matrix td {
    padding: var(--sp-2);
    border-bottom: 1px solid var(--line);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .rounds-matrix th:first-child,
  .rounds-matrix td:first-child {
    text-align: left;
  }

  .sticky-col {
    position: sticky;
    left: 0;
    background-color: var(--asphalt-800);
    z-index: 2;
  }

  .who {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }

  .participant-name {
    min-inline-size: 4ch;
    overflow-wrap: anywhere;
  }

  .rk {
    font-family: var(--font-display);
    color: var(--paint);
    white-space: nowrap;
  }

  .cell-static,
  .cell-btn {
    display: inline-grid;
    justify-items: end;
    gap: 2px;
    background: transparent;
    border: 0;
    border-radius: var(--radius-sm);
  }

  .cell-btn {
    min-height: var(--control-h);
    min-width: var(--control-h);
    padding: var(--sp-1);
    cursor: pointer;
    border: 1px solid var(--line);
  }

  .cell-btn:hover {
    border-color: var(--paint);
  }

  .ready-row .sticky-col {
    box-shadow: inset 3px 0 0 var(--ok);
  }

  @media (max-width: 420px) {
    .matrix-heading,
    .rounds-matrix th,
    .rounds-matrix td {
      padding-inline: var(--sp-1);
    }
  }
</style>
