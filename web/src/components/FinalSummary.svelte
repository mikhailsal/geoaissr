<script lang="ts">
  import { resultText } from '../i18n/results';
  import { matchStopReason } from '../i18n/service';

  import { ghostName, unranked } from '../lib/ghost';
  import confetti from 'canvas-confetti';
  import { prefersReducedMotion } from '../lib/keys';
  import type { AvatarAppearance } from '$shared/avatar';
  import { isDynamicGoal } from '$shared/match-goals';
  import { goalLabel } from '../lib/match-goal';
  import { matchWinners, type MatchResults } from '../lib/match-results';
  import type { ReplayStandings } from '../lib/replay-standings';
  import { UI } from '../i18n/messages';
  import { formatNumber, formatPoints, formatRounds } from '../i18n/format';
  import ResultsFigure from './ResultsFigure.svelte';
  import Leaderboard from './Leaderboard.svelte';

  let {
    fin,
    roundNums,
    replayStandings,
    appearance,
    archive = false,
    viewerWon = false,
  }: {
    fin: MatchResults;
    roundNums: number[];
    replayStandings: ReplayStandings;
    appearance?: AvatarAppearance;
    archive?: boolean;
    viewerWon?: boolean;
  } = $props();

  const contestants = $derived(
    fin.winCondition === 'damage'
      ? fin.standings.filter(({ id }) => fin.damage?.some((seat) => seat.id === id))
      : fin.standings,
  );
  const showRace = $derived(
    contestants.length > 1 &&
      roundNums.some((number) =>
        contestants.some((player) => replayStandings.get(number)?.get(player.id)?.rank != null),
      ),
  );
  const topWinners = $derived(matchWinners(fin));
  const champion = $derived(
    topWinners.length === 1 && fin.playedRounds ? topWinners[0] : undefined,
  );
  const bestHuman = $derived(contestants.find((s) => !s.isAi && !s.isGhost));
  const survivor = $derived(fin.damage?.find((seat) => seat.id === champion?.id));
  const headline = $derived.by(() => {
    if (fin.stopReason || (isDynamicGoal(fin) && !fin.completed)) return resultText.interrupted;
    if (fin.playedRounds && !topWinners.length) return resultText.noWinner;
    if (fin.playedRounds === 0 || topWinners.length === 0) {
      return UI.final.emptyFinal;
    }
    if (topWinners.length > 1) {
      return UI.final.tieHeading(topWinners.map(ghostName));
    }
    const sole = topWinners[0];
    if (!sole) return UI.final.emptyFinal;
    return sole.isAi ? UI.final.winnerAi(sole.name) : UI.final.winnerHuman(ghostName(sole));
  });
  let hero = $state<HTMLElement>();
  let figure: HTMLDivElement | undefined = $state();
  let celebrated = false;

  function burst(anchor: HTMLElement, particles: number) {
    const rect = anchor.getBoundingClientRect();
    if (
      document.hidden ||
      rect.bottom <= 0 ||
      rect.top >= window.innerHeight ||
      prefersReducedMotion()
    )
      return;
    // Keep the arc close to the portrait, even when its card is just below the header.
    try {
      void confetti({
        particleCount: particles,
        spread: 130,
        startVelocity: 14,
        gravity: 0.75,
        scalar: 1.15,
        origin: {
          x: (rect.left + rect.width / 2) / window.innerWidth,
          y: Math.max(0, rect.top + rect.height * 0.22) / window.innerHeight,
        },
      });
    } catch {
      // Results are still usable without canvas support.
    }
  }

  $effect(() => {
    if (!viewerWon || archive || celebrated || prefersReducedMotion()) return;
    const anchor = figure ?? hero;
    if (!anchor) return;
    let timer: ReturnType<typeof setTimeout>;
    let visible = false;
    const schedule = () => {
      clearTimeout(timer);
      if (document.hidden || !visible || celebrated) return;
      timer = setTimeout(() => {
        celebrated = true;
        burst(anchor, 85);
        timer = setTimeout(() => {
          burst(anchor, 55);
        }, 550);
      }, 220);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      schedule();
    });
    observer.observe(anchor);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', schedule);
      clearTimeout(timer);
    };
  });
</script>

<div class="overview" class:solo={!showRace}>
  <section class="panel hero" bind:this={hero}>
    {#if champion}<div class="figure" bind:this={figure}>
        <ResultsFigure celebrate={!archive} player={champion} {appearance} />
      </div>{/if}
    <div class="winner">
      <svelte:element this={archive ? 'h2' : 'h1'} class="title"
        >{resultText.matchResults}</svelte:element
      >
      {#if archive}
        <h3 class="display-title winner-line">{headline}</h3>
      {:else}
        <h2 class="display-title winner-line" tabindex="-1">{headline}</h2>
      {/if}
      {#if fin.standings.some((row) => row.isGhost)}
        <p class="sub-line" data-testid="ghost-unranked">{unranked}</p>
      {/if}
      {#if fin.playedRounds && topWinners[0]}<strong
          >{#if survivor}{formatNumber(survivor.health)} HP ·
          {/if}{formatPoints(topWinners[0].totalScore)}</strong
        >{/if}
      {#if topWinners.length === 1 && topWinners[0]?.isAi && bestHuman}
        <p class="sub-line">{UI.final.bestHuman(bestHuman.name)}</p>
      {/if}
      {#if fin.stopReason}<p class="sub-line">{matchStopReason(fin.stopReason)}</p>{/if}
      {#if isDynamicGoal(fin)}
        <p class="sub-line">{goalLabel(fin)} · {formatRounds(fin.playedRounds)}</p>
      {:else if fin.playedRounds > 0 && fin.playedRounds < fin.plannedRounds}
        <p class="sub-line">{UI.final.earlyFinish(fin.playedRounds, fin.plannedRounds)}</p>
      {/if}
    </div>
  </section>
  {#if showRace}
    <Leaderboard standings={contestants} rounds={roundNums} places={replayStandings} />
  {/if}
</div>

<style>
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
  .title {
    margin: 0;
    font: 500 var(--text-xs)/1.4 var(--font-ui);
    color: var(--paper-dim);
  }
  .winner-line {
    font-size: clamp(20px, 2vw, 26px);
    color: var(--paper);
  }

  .sub-line {
    margin: 0;
    color: var(--paper-dim);
  }

  @media (min-width: 921px) {
    .solo .hero {
      flex-direction: row-reverse;
      min-height: 150px;
      justify-content: space-between;
    }
    .solo .figure {
      height: 160px;
      margin-inline: 10%;
    }
    .solo .winner {
      background: linear-gradient(90deg, var(--asphalt-800), transparent);
      padding: var(--sp-6);
      min-width: 0;
    }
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
  }
  @media (max-width: 540px) {
    .winner {
      padding: var(--sp-3);
    }
  }
</style>
