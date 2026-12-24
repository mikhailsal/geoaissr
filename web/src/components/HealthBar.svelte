<script lang="ts">
  interface Props {
    health: number;
    maximum: number;
    damage?: number;
    animated?: boolean;
  }

  let { health, maximum, damage = 0, animated = false }: Props = $props();

  // Keep even the last point visible. Only a KO empties the track.
  function extent(value: number, limit: number): string {
    return value > 0 && limit > 0 ? `max(2px, ${Math.min(100, (value / limit) * 100)}%)` : '0px';
  }

  const hit = $derived(animated && damage > 0);
</script>

<!-- Numeric health and loss are part of the containing player's label. -->
<span
  class="health-bar"
  class:hit
  class:critical={health <= maximum / 4}
  class:wounded={health <= maximum / 2}
  style:--remaining={extent(health, maximum)}
  style:--before={extent(health + damage, maximum)}
  aria-hidden="true"
>
  {#if hit}<span class="trail"></span>{/if}
  <span class="fill"></span>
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
  .trail {
    position: absolute;
    inset: 0 auto 0 0;
    width: var(--remaining);
    background: var(--ok);
  }

  .wounded .fill {
    background: var(--paint);
  }

  .critical .fill {
    background: var(--signal);
  }

  .trail {
    background: var(--signal);
  }

  .critical .trail {
    background: var(--paper);
  }

  @media (prefers-reduced-motion: no-preference) {
    .hit .fill {
      animation: drain var(--dur-panel) var(--ease) backwards;
    }

    .trail {
      animation: drain var(--dur-sort) var(--ease) var(--dur-panel) backwards;
    }
  }

  @keyframes drain {
    from {
      width: var(--before);
    }
  }
</style>
