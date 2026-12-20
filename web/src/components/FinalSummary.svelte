<script lang="ts">
  import confetti from 'canvas-confetti';
  import { prefersReducedMotion } from '../lib/keys';
  import type { AvatarAppearance } from '$shared/avatar';
  import type { MatchResults } from '../lib/match-results';
  import type { ReplayStandings } from '../lib/replay-standings';
  import { RU } from '../i18n/ru';
  import { formatPointsRu } from '../i18n/format';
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

  const showRace = $derived(
    fin.standings.length > 1 &&
      roundNums.some((number) =>
        fin.standings.some((player) => replayStandings.get(number)?.get(player.id)?.rank != null),
      ),
  );
  const topWinners = $derived(fin.standings.filter((s) => s.rank === 1));
  const champion = $derived(
    topWinners.length === 1 && fin.playedRounds ? topWinners[0] : undefined,
  );
  const bestHuman = $derived(fin.standings.find((s) => !s.isAi));
  const headline = $derived.by(() => {
    if (fin.playedRounds === 0 || topWinners.length === 0) {
      return RU.final.emptyFinal;
    }
    if (topWinners.length > 1) {
      return RU.final.tieHeading(topWinners.map((w) => w.name));
    }
    const sole = topWinners[0];
    if (!sole) return RU.final.emptyFinal;
    return sole.isAi ? RU.final.winnerAi(sole.name) : RU.final.winnerHuman(sole.name);
  });
  let hero: HTMLElement;
  let figure: HTMLDivElement | undefined = $state();
  let celebrated = false;
  $effect(() => {
    if (!viewerWon || archive || celebrated || prefersReducedMotion()) return;
    const frame = requestAnimationFrame(() => {
      if (celebrated) return;
      celebrated = true;
      // A tie has no single portrait. Anchor the burst to the winners' card instead.
      const rect = (figure ?? hero).getBoundingClientRect();
      try {
        void confetti({
          particleCount: 70,
          spread: 95,
          startVelocity: 22,
          origin: {
            x: (rect.left + rect.width / 2) / window.innerWidth,
            y: (rect.top + rect.height * 0.22) / window.innerHeight,
          },
        });
      } catch {
        // Canvas can be unavailable in headless browsers.
      }
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  });
</script>

<div class="overview" class:solo={!showRace}>
  <section class="panel hero" bind:this={hero}>
    {#if champion}<div class="figure" bind:this={figure}>
        <ResultsFigure celebrate={!archive} player={champion} {appearance} />
      </div>{/if}
    <div class="winner">
      <svelte:element this={archive ? 'h2' : 'h1'} class="title">Итоги матча</svelte:element>
      <svelte:element this={archive ? 'h3' : 'h2'} class="display-title winner-line"
        >{headline}</svelte:element
      >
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
  {#if showRace}
    <Leaderboard standings={fin.standings} rounds={roundNums} places={replayStandings} />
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
