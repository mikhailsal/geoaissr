<script lang="ts">
  import { expoOut } from 'svelte/easing';
  import type { TransitionConfig } from 'svelte/transition';
  import type { ClientViewState } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import { formatTimerClock } from '../i18n/format';
  import { prefersReducedMotion } from '../lib/keys';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  /**
   * The closed shutter before a round: two asphalt leaves that meet on a yellow road line. The
   * upper leaf names the round and its rules, the lower one shows the loading state and then the
   * count. When the round starts the leaves part and uncover the panorama, and the zero of the
   * count stays over it for a moment: the count sound has four beeps, the last one at the start.
   */
  interface Props {
    view: ClientViewState;
    countdownSeconds: number | null;
    /** The map and the region of the match, as the lobby names them. */
    mapTitle: string;
    onRetryRound: (gen: number) => void;
    onEndMatch: () => void;
  }

  let { view, countdownSeconds, mapTitle, onRetryRound, onEndMatch }: Props = $props();

  // The leaves keep their last content while they slide away, after `view.loading` is gone.
  const loading = $derived(view.loading);
  const rules = $derived(
    [
      mapTitle,
      formatTimerClock(view.roundDurationSec * 1000),
      view.moveEnabled ? null : 'без движения',
    ].filter((rule): rule is string => !!rule),
  );

  /** Marks the shutter as opening: the styles below hand the pointer over and swap the count. */
  function markParting(node: HTMLElement): void {
    node.parentElement?.classList.add('parting');
  }

  function part(node: HTMLElement, { direction }: { direction: -1 | 1 }): TransitionConfig {
    markParting(node);
    return {
      duration: prefersReducedMotion() ? 0 : 400,
      easing: expoOut,
      css: (_t, u) => `transform: translateY(${String(direction * u * 100)}%)`,
    };
  }

  /** The zero holds for the first 240ms, then fades; it grows a little unless motion is reduced. */
  function flash(node: HTMLElement): TransitionConfig {
    markParting(node);
    const grow = prefersReducedMotion() ? 0 : 0.25;
    return {
      duration: 600,
      css: (t, u) =>
        `opacity: ${String(Math.min(1, t / 0.6))}; transform: scale(${String(1 + grow * expoOut(u))})`,
    };
  }
</script>

<div class="loading-veil" role="status" aria-live="polite">
  <div class="leaf upper" out:part={{ direction: -1 }}>
    <div class="title-block">
      <p class="round-title display-title">
        {RU.round.roundTitle(view.roundNumber, view.totalRounds)}
      </p>
      <p class="rules">
        {#each rules as rule (rule)}<span>{rule}</span>{/each}
        <RoundGrowthTag roundNumber={view.roundNumber} settings={view} />
      </p>
    </div>
    <div class="road-line" aria-hidden="true"></div>
  </div>
  <div class="leaf lower" out:part={{ direction: 1 }}>
    <div class="state-block">
      {#if loading?.prepError}
        <p class="err-line">
          {view.viewerIsHost ? RU.round.prepFailedHost : RU.round.prepFailedGuest}
        </p>
        <p class="muted">{loading.prepError}</p>
        {#if view.viewerIsHost}
          <div class="err-actions">
            <button
              type="button"
              class="btn btn-primary"
              onclick={() => {
                onRetryRound(view.gen);
              }}
            >
              {RU.join.retry}
            </button>
            <button type="button" class="btn btn-danger" onclick={onEndMatch}>
              {RU.lobby.endMatchMenu}
            </button>
          </div>
        {/if}
      {:else if countdownSeconds !== null}
        {#key countdownSeconds}
          <p class="countdown display-title">{countdownSeconds}</p>
        {/key}
      {:else}
        <p class="loading-label">{RU.round.loadingPano}</p>
        {#if loading && loading.waitingFor.length > 0}
          <p class="muted">{RU.round.waitingForPlayers(loading.waitingFor)}</p>
        {/if}
      {/if}
    </div>
  </div>
  <p class="zero display-title" aria-hidden="true" out:flash>0</p>
</div>

<style>
  .loading-veil {
    position: absolute;
    inset: 0;
    z-index: 24;
    overflow: hidden;
  }

  /* The uncovered panorama takes the pointer at once. */
  .loading-veil:global(.parting) {
    pointer-events: none;
  }

  .leaf {
    position: absolute;
    left: 0;
    right: 0;
    height: 50%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 0 var(--sp-4);
    background-color: var(--asphalt-900);
    text-align: center;
  }

  .upper {
    top: 0;
    justify-content: flex-end;
  }

  .lower {
    bottom: 0;
    justify-content: flex-start;
  }

  .title-block,
  .state-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    max-width: 40rem;
    animation: settle var(--dur-panel) var(--ease) backwards;
  }

  .title-block {
    padding-bottom: var(--sp-8);
  }

  .state-block {
    padding-top: var(--sp-8);
  }

  .round-title,
  .rules,
  .loading-label,
  .countdown,
  .zero,
  .muted,
  .err-line {
    margin: 0;
  }

  .round-title {
    font-size: clamp(var(--text-xl), 6vw, var(--text-2xl));
    line-height: 1.1;
    color: var(--paper);
  }

  .rules {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--sp-1) var(--sp-4);
    color: var(--paper-dim);
    font-variant-numeric: tabular-nums;
  }

  /* The centre line of the road: it runs while the round is being prepared. */
  .road-line {
    position: absolute;
    left: 0;
    bottom: -2px;
    width: calc(100% + 96px);
    height: 4px;
    background-image: repeating-linear-gradient(
      to right,
      var(--paint) 0 56px,
      transparent 56px 96px
    );
    animation: road 900ms linear infinite;
  }

  .loading-label {
    font-size: var(--text-lg);
  }

  .countdown,
  .zero {
    font-size: clamp(var(--text-3xl), 22dvh, 180px);
    line-height: 1;
    color: var(--paint);
    font-variant-numeric: tabular-nums;
  }

  .countdown {
    animation: beat var(--dur-panel) var(--ease);
  }

  /* The zero stands where the count stood and takes its place when the leaves part. */
  .zero {
    position: absolute;
    top: calc(50% + var(--sp-8));
    left: 0;
    right: 0;
    text-align: center;
    visibility: hidden;
    pointer-events: none;
    -webkit-text-stroke: 6px var(--asphalt-900);
    paint-order: stroke fill;
  }

  .loading-veil:global(.parting) .zero {
    visibility: visible;
  }

  .loading-veil:global(.parting) .countdown {
    visibility: hidden;
  }

  .err-line {
    color: var(--signal);
    font-weight: 700;
  }

  .muted {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }

  .err-actions {
    display: flex;
    justify-content: center;
    gap: var(--sp-2);
  }

  @keyframes settle {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  @keyframes beat {
    from {
      opacity: 0;
      transform: scale(0.85);
    }
  }

  @keyframes road {
    to {
      transform: translateX(-96px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .road-line {
      animation: none;
    }
  }
</style>
