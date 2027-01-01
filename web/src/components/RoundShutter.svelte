<script lang="ts">
  import CountryName from './CountryName.svelte';
  import { mapTitle } from '../lib/ghost';
  import { isAreaRegionId } from '$shared/region-ids';
  import { regionLabel } from '../i18n/geography';
  import { getRegionLabel } from '$shared/regions';
  import { expoOut } from 'svelte/easing';
  import type { TransitionConfig } from 'svelte/transition';
  import type { ClientViewState } from '$shared/protocol';
  import { formatRoundCamera, UI } from '../i18n/messages';
  import { formatTimerClock } from '../i18n/format';
  import { removeFlagPreview } from '../lib/flag-preview';
  import { prefersReducedMotion } from '../lib/keys';
  import { goalLabel, roundTitle } from '../lib/match-goal';
  import RoundGrowthTag from './RoundGrowthTag.svelte';

  /**
   * The closed shutter before a round: two asphalt leaves that meet on a yellow road line. The
   * upper leaf names the round and its rules, the lower one shows the loading state and then the
   * count: 3, 2, 1 and, on the fourth beep of the count sound, 0. A beat later the leaves part
   * and uncover the panorama, and the 0 fades where it stood.
   */
  interface Props {
    view: ClientViewState;
    countdownSeconds: number | null;
    onRetryRound: (gen: number) => void;
    onEndMatch: () => void;
  }

  let { view, countdownSeconds, onRetryRound, onEndMatch }: Props = $props();

  // The leaves keep their last content while they slide away, after `view.loading` is gone.
  const loading = $derived(view.loading);
  const mixed = $derived((view.cameraModes?.length ?? 1) > 1);
  const camera = $derived.by(() => {
    const movement = view.nmpz ? 'nmpz' : view.moveEnabled ? 'moving' : 'stationary';
    return formatRoundCamera(
      view.blinkSeconds === undefined
        ? { mode: movement }
        : { mode: 'blink', seconds: view.blinkSeconds, movement },
    );
  });

  /** Marks the shutter as opening: the styles below hand the pointer over and swap the count. */
  function markParting(node: HTMLElement): void {
    removeFlagPreview();
    node.parentElement?.classList.add('parting');
  }

  function part(node: HTMLElement, { direction }: { direction: -1 | 1 }): TransitionConfig {
    markParting(node);
    return {
      duration: view.blinkSeconds || prefersReducedMotion() ? 0 : 400,
      easing: expoOut,
      css: (_t, u) => `transform: translateY(${String(direction * u * 100)}%)`,
    };
  }

  /** The 0 fades where it stood; it grows a little unless motion is reduced. */
  function flash(node: HTMLElement): TransitionConfig {
    markParting(node);
    const grow = prefersReducedMotion() ? 0 : 0.25;
    return {
      duration: view.blinkSeconds ? 0 : 400,
      css: (t, u) =>
        `opacity: ${String(Math.min(1, t / 0.75))}; transform: scale(${String(1 + grow * expoOut(u))})`,
    };
  }
</script>

<div class="loading-veil" role="status" aria-live="polite">
  <div class="leaf upper" out:part={{ direction: -1 }}>
    <div class="title-block">
      <p class="round-title display-title">
        {roundTitle(view)}
      </p>
      <p class="rules">
        <span
          >{mapTitle(view)} · {#if isAreaRegionId(view.region)}{regionLabel(
              view.region,
            )}{:else}<CountryName name={getRegionLabel(view.region)} />{/if}</span
        >
        <span>{formatTimerClock(view.roundDurationSec * 1000)}</span>
        <span class:mixed>{camera}</span>
        {#if goalLabel(view)}<span>{goalLabel(view)}</span>{/if}
        <RoundGrowthTag roundNumber={view.roundNumber} settings={view} />
      </p>
    </div>
    <div class="road-line" aria-hidden="true"></div>
  </div>
  <div class="leaf lower" out:part={{ direction: 1 }}>
    <div class="state-block">
      {#if loading?.prepError}
        <p class="err-line">
          {view.viewerIsHost ? UI.round.prepFailedHost : UI.round.prepFailedGuest}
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
              {UI.join.retry}
            </button>
            <button type="button" class="btn btn-danger" onclick={onEndMatch}>
              {UI.lobby.endMatchMenu}
            </button>
          </div>
        {/if}
      {:else if countdownSeconds !== null}
        {#key countdownSeconds}
          <p class="countdown display-title" class:last={countdownSeconds === 0}>
            {countdownSeconds}
          </p>
        {/key}
      {:else}
        <p class="loading-label">{UI.round.loadingPano}</p>
        {#if loading && loading.waitingFor.length > 0}
          <p class="muted">{UI.round.waitingForPlayers(loading.waitingFor)}</p>
        {/if}
      {/if}
    </div>
  </div>
  <p class="zero display-title" aria-hidden="true" out:flash>0</p>
</div>

<style>
  .loading-veil {
    /* How far the title and the count stand from the line where the leaves meet. */
    --leaf-gap: var(--sp-8);
    position: absolute;
    inset: 0;
    z-index: 24;
    overflow: hidden;
  }

  /* A phone held sideways: half of the screen is barely as tall as an error with its buttons. */
  @media (max-height: 420px) {
    .loading-veil {
      --leaf-gap: var(--sp-3);
    }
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
    padding-bottom: var(--leaf-gap);
  }

  .state-block {
    padding-top: var(--leaf-gap);
  }

  /* An error that is still taller than its leaf scrolls, so that the host reaches the buttons. */
  .lower:has(.err-line) {
    overflow-y: auto;
  }

  .lower:has(.err-line) .state-block {
    flex-shrink: 0;
    padding-bottom: var(--sp-3);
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
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--sp-1) var(--sp-4);
    color: var(--paper-dim);
    font-variant-numeric: tabular-nums;
  }

  .mixed {
    color: var(--paint);
    font-weight: 700;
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

  /*
   * A numeral lands on its beep at once, at full strength, and recedes until the next one. An
   * entrance that eases in would trail the beep, which has no attack.
   */
  .countdown {
    animation: recede 1000ms cubic-bezier(0.3, 0.1, 0.5, 1) forwards;
  }

  /* The 0 stays at full strength: the shutter parts on it. */
  .countdown.last {
    animation: land var(--dur-fast) var(--ease);
  }

  /* This 0 stands where the count stood and takes its place when the leaves part. */
  .zero {
    position: absolute;
    top: calc(50% + var(--leaf-gap));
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

  @keyframes recede {
    from {
      opacity: 1;
      transform: scale(1.08);
    }
    to {
      opacity: 0.3;
      transform: scale(0.7);
    }
  }

  @keyframes land {
    from {
      transform: scale(1.08);
    }
  }

  @keyframes road {
    to {
      transform: translateX(-96px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .road-line,
    .countdown {
      animation: none;
    }
  }
</style>
