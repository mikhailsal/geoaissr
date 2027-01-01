<script lang="ts">
  import { resultText } from '../i18n/results';

  import { onMount, untrack } from 'svelte';
  import { quadInOut } from 'svelte/easing';
  import { prefersReducedMotion, Tween } from 'svelte/motion';
  import type { DamageSeat } from '$shared/protocol';
  import { DEFAULT_STARTING_HEALTH } from '$shared/storage-schemas';
  import { formatNumber } from '../i18n/format';
  import HealthBar from './HealthBar.svelte';

  let {
    seat,
    maximum = DEFAULT_STARTING_HEALTH,
    animated = false,
    round = false,
    played,
    total,
    contestScore,
  }: {
    seat?: DamageSeat;
    maximum?: number;
    animated?: boolean;
    round?: boolean;
    played?: Set<string>;
    total?: number;
    contestScore?: number;
  } = $props();

  const hold = 450;
  const duration = 900;
  const blockDrain = new Tween(0, { easing: quadInOut });
  let result = $state<HTMLDivElement>();
  let roundProgress = $state(0);
  let skipped = $state(false);
  let paused = $state(false);
  const hit = $derived(animated && !!seat?.damage && !prefersReducedMotion.current && !skipped);
  const progress = $derived(hit ? (round ? roundProgress : blockDrain.current) : 1);
  const struck = $derived(round && hit && progress > 0);

  onMount(() => {
    if (!round) void blockDrain.set(1, { duration: hit ? 480 : 0 });
  });

  // WebSocket snapshots replace the seat even on ready changes. Only a new round
  // (keyed by the parent) gets a fresh clock, not an update or a return from standings.
  const target = $derived(round && animated && seat?.damage ? seat.id : undefined);
  $effect(() => {
    const id = target;
    if (!id || !result) return;
    if (prefersReducedMotion.current || untrack(() => played?.has(id))) {
      skipped = true;
      played?.add(id);
      return;
    }
    return playVisibleHit(id, result);
  });

  function watchBar(row: HTMLDivElement, change: (visible: boolean) => void) {
    // A knockout can wrap onto another line. Watch the actual track, not the label.
    const track = row.querySelector('.health-bar') ?? row;
    const table = row.closest('table');
    const heading = table?.tHead;
    const footer = row.closest('.results-layout')?.querySelector(':scope > .actions');
    const threshold = 0.5;
    let intersecting = false;

    // IntersectionObserver handles clipping but not sticky elements painted over the bar.
    function update() {
      if (!intersecting || document.hidden) {
        change(false);
        return;
      }
      const box = track.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const top = heading?.getBoundingClientRect().bottom ?? 0;
      const bottom = footer?.getBoundingClientRect().top ?? window.innerHeight;
      change(middle >= top && middle < bottom);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        intersecting = (entries.at(-1)?.intersectionRatio ?? 0) >= threshold;
        update();
      },
      { threshold },
    );
    observer.observe(track);
    const resize = new ResizeObserver(update);
    for (const element of [table, heading, footer]) if (element) resize.observe(element);
    document.addEventListener('scroll', update, true);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      resize.disconnect();
      document.removeEventListener('scroll', update, true);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('resize', update);
    };
  }

  function playVisibleHit(id: string, row: HTMLDivElement) {
    let elapsed = 0;
    let previous = 0;
    let frame = 0;

    function advance(now: number) {
      // Count painted frames, not time spent mounting the map or in a background tab.
      // Bound a slow frame so it cannot spend the entire hit in one jump.
      const delta = previous ? Math.min(80, now - previous) : 0;
      previous = now;
      if (elapsed <= hold && elapsed + delta > hold) played?.add(id);
      elapsed += delta;
      if (elapsed > hold) roundProgress = quadInOut(Math.min(1, (elapsed - hold) / duration));
      if (elapsed < hold + duration) frame = requestAnimationFrame(advance);
      else unwatch();
    }

    const unwatch = watchBar(row, (visible) => {
      if (visible === !!frame) return;
      paused = !visible;
      cancelAnimationFrame(frame);
      previous = 0;
      frame = visible ? requestAnimationFrame(advance) : 0;
    });

    return () => {
      unwatch();
      cancelAnimationFrame(frame);
    };
  }
</script>

<div
  bind:this={result}
  class="damage-result"
  class:round
  class:struck
  class:paused
  data-testid="damage-result"
>
  {#if seat}
    <HealthBar
      health={seat.health}
      {maximum}
      damage={seat.damage}
      {animated}
      {progress}
      {round}
      {struck}
    />
    <div class="numbers">
      <span
        class="hp"
        data-start={hit ? `${formatNumber(seat.health + seat.damage)} HP` : undefined}
      >
        <span>{formatNumber(seat.health + Math.ceil(seat.damage * (1 - progress)))} HP</span>
      </span>
      {#if seat.damage}
        <b class:animated>−{formatNumber(seat.damage)} HP</b>
      {/if}
    </div>
    {#if seat.eliminatedRound}
      <span
        class="out"
        class:pending={round && !seat.forfeitedRound && progress < 1}
        class:knockout={hit && !seat.forfeitedRound && (!round || progress === 1)}
        >{seat.forfeitedRound ? resultText.left : resultText.knockout} · {resultText.shortRound}{seat.eliminatedRound}</span
      >
      {#if total !== undefined && contestScore !== undefined && total !== contestScore}
        <span>{resultText.beforeElimination}: {formatNumber(contestScore)}</span>
      {/if}
    {/if}
  {:else}
    <span>{resultText.notRanked}</span>
  {/if}
</div>

<style>
  .damage-result {
    --hit-duration: 480ms;
    display: grid;
    gap: 2px;
    margin-top: var(--sp-1);
    text-align: left;
    font: 550 var(--text-xs)/1.3 var(--font-ui);
    font-variant-numeric: tabular-nums;
    color: var(--paper-dim);
  }
  .numbers {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--sp-1);
    justify-content: space-between;
    white-space: nowrap;
    color: var(--paper);
  }
  /* Reserve the starting digits so crossing a thousands boundary cannot rewrap the row. */
  .hp {
    display: grid;
  }
  .hp::before,
  .hp > span {
    grid-area: 1 / 1;
  }
  .hp::before {
    content: attr(data-start);
  }
  .hp::before,
  .pending {
    visibility: hidden;
  }
  b,
  .out {
    color: var(--signal);
  }
  .round {
    --health-height: 18px;
    --hit-duration: 0ms;
    display: flex;
    align-items: center;
    gap: var(--sp-1) var(--sp-2);
    flex-wrap: wrap;
    margin: 0;
    min-height: 24px;
  }
  .round .numbers {
    align-items: center;
    gap: var(--sp-2);
    font-weight: 700;
  }
  /* Align the scales even when a leader has no loss badge. */
  @container (min-width: 340px) {
    .round .numbers {
      min-width: 12rem;
    }
  }
  .round .hp {
    font-size: var(--text-base);
    text-align: right;
  }
  .round b {
    padding: 0 var(--sp-2);
    line-height: 24px;
    border-radius: var(--radius-sm);
    color: var(--asphalt-900);
    background: var(--signal);
  }
  @media (prefers-reduced-motion: no-preference) {
    .paused {
      --strike-state: paused;
    }
    .struck b {
      transform-origin: right;
      animation: strike 600ms var(--ease);
      animation-play-state: var(--strike-state, running);
    }
    @keyframes strike {
      from {
        transform: translateY(-5px) scale(1.06);
        background: var(--paper);
      }
    }
    .damage-result:not(.round) b.animated {
      animation: hit 520ms ease-out;
    }
    .knockout {
      transform-origin: left;
      animation: impact var(--dur-panel) var(--ease) var(--hit-duration);
    }
    @keyframes impact {
      from {
        transform: scale(1.06);
        color: var(--paper);
      }
    }
    @keyframes hit {
      from {
        transform: translateY(-4px);
        color: var(--paper);
      }
    }
  }
</style>
