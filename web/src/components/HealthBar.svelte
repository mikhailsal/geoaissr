<script lang="ts">
  interface Props {
    health: number;
    maximum: number;
    damage?: number;
    animated?: boolean;
    progress?: number;
    round?: boolean;
    struck?: boolean;
  }

  let {
    health,
    maximum,
    damage = 0,
    animated = false,
    progress = 1,
    round = false,
    struck = false,
  }: Props = $props();

  function fraction(value: number, limit: number): number {
    return limit > 0 ? Math.min(1, value / limit) : 0;
  }

  const hit = $derived(animated && damage > 0);
  const current = $derived(hit ? health + damage * (1 - progress) : health);
  const level = $derived(round ? current : health);
</script>

<!-- Numeric health and loss are part of the containing player's label. -->
<span
  class="health-bar"
  class:hit
  class:round
  class:struck
  class:draining={round && progress < 1}
  class:critical={level <= maximum / 4}
  class:wounded={level <= maximum / 2}
  class:alive={level > 0}
  style:--remaining={fraction(health, maximum)}
  style:--before={fraction(health + damage, maximum)}
  aria-hidden="true"
>
  {#if hit}<span class="trail"></span>{/if}
  <span class="fill" style:transform="scaleX({fraction(current, maximum)})"></span>
  {#if round}
    <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">
      <path
        d="M10 0v1M20 0v1M30 0v1M40 0v1M50 0v1M60 0v1M70 0v1M80 0v1M90 0v1"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  {/if}
</span>

<style>
  .health-bar {
    display: block;
    position: relative;
    width: 100%;
    height: var(--health-height, 8px);
    border-radius: var(--radius-sm);
    background: var(--line);
    overflow: hidden;
    contain: paint;
  }

  .fill,
  .trail,
  .alive::after {
    position: absolute;
    inset: 0;
    transform-origin: left;
    background: var(--health-color, var(--ok));
  }

  /* Keep even the last point visible. Only a KO empties the track. */
  .alive::after {
    content: '';
    width: 2px;
  }

  .wounded {
    --health-color: var(--paint);
  }

  .critical {
    --health-color: var(--signal);
  }

  .trail {
    transform: scaleX(var(--remaining));
    background: var(--signal);
  }

  .critical .trail {
    background: var(--paper);
  }

  .round {
    width: auto;
    flex: 1 1 72px;
  }

  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    stroke: var(--arc-stroke);
    stroke-width: 2;
  }

  /* Keep the old edge intact until the counter and fill have both landed. */
  .draining .trail {
    transform: scaleX(var(--before));
  }

  @media (prefers-reduced-motion: no-preference) {
    .struck .fill {
      animation: strike 680ms ease-out;
      animation-play-state: var(--strike-state, running);
    }

    .struck:not(.draining) .trail {
      animation: drain 550ms ease-in-out backwards;
    }

    .critical.hit:not(.round) .fill {
      animation: flash var(--dur-panel) ease-out;
    }

    .hit:not(.round) .trail {
      animation: drain 500ms ease-in-out var(--hit-duration) backwards;
    }
  }

  /* A single bar-wide impact still reads when the loss is less than a pixel. */
  @keyframes strike {
    from {
      background: var(--paper);
    }
  }

  @keyframes flash {
    from {
      filter: brightness(1.45);
    }
  }

  @keyframes drain {
    from {
      transform: scaleX(var(--before));
    }
  }
</style>
