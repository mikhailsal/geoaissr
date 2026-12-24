<script lang="ts">
  interface Props {
    health: number;
    maximum: number;
    damage?: number;
    animated?: boolean;
    progress?: number;
  }

  let { health, maximum, damage = 0, animated = false, progress = 1 }: Props = $props();

  function fraction(value: number, limit: number): number {
    return limit > 0 ? Math.min(1, value / limit) : 0;
  }

  const hit = $derived(animated && damage > 0);
  const current = $derived(hit ? health + damage * (1 - progress) : health);
</script>

<!-- Numeric health and loss are part of the containing player's label. -->
<span
  class="health-bar"
  class:hit
  class:critical={health <= maximum / 4}
  class:wounded={health <= maximum / 2}
  class:alive={health > 0}
  style:--remaining={fraction(health, maximum)}
  style:--before={fraction(health + damage, maximum)}
  aria-hidden="true"
>
  {#if hit}<span class="trail"></span>{/if}
  <span class="fill" style:transform="scaleX({fraction(current, maximum)})"></span>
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

  @media (prefers-reduced-motion: no-preference) {
    .critical.hit .fill {
      animation: flash var(--dur-panel) ease-out;
    }

    .hit .trail {
      animation: drain 500ms ease-in-out var(--hit-duration) backwards;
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
