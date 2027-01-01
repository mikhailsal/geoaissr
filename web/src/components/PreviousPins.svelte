<script lang="ts">
  import { previousCopy } from '../i18n/round';
  import type { LatLng } from '$shared/score';
  import { layoutPreviousPins, type PreviousPin, type Project } from '../lib/previous-pins';

  let {
    pins,
    markers,
    project,
    selectedId,
    offline = false,
  }: {
    pins: readonly PreviousPin[];
    markers: readonly LatLng[];
    project: Project;
    selectedId: string | null;
    offline?: boolean;
  } = $props();

  let width = $state(0);
  let height = $state(0);
  let active = $state<string | null>(null);
  const points = $derived(layoutPreviousPins(pins, markers, project, width, height, offline));
  const detail = $derived(points.find(({ pin }) => pin.id === active));
</script>

<svelte:window
  onpointerdown={() => (active = null)}
  onkeydown={(event: KeyboardEvent) => {
    if (event.key === 'Escape') active = null;
  }}
/>

<div class="overlay" bind:clientWidth={width} bind:clientHeight={height}>
  <svg width="100%" height="100%" aria-hidden="true">
    {#each points as { pin, anchor, position, current } (pin.id)}
      {#if current}
        <line
          data-testid="previous-link"
          x1={position.x}
          y1={position.y}
          x2={current.x}
          y2={current.y}
          stroke={pin.fill}
          stroke-width="3"
          stroke-dasharray="0 7"
          stroke-linecap="round"
          opacity="0.8"
        />
      {/if}
      {#if position !== anchor}
        <circle cx={anchor.x} cy={anchor.y} r="3" fill={pin.fill} />
      {/if}
      {#if position !== anchor && (!current || Math.hypot(current.x - anchor.x, current.y - anchor.y) > 14)}
        <line
          x1={position.x}
          y1={position.y}
          x2={anchor.x}
          y2={anchor.y}
          stroke={pin.fill}
          stroke-width="2"
        />
      {/if}
    {/each}
  </svg>
  {#each points as { pin, position } (pin.id)}
    <button
      type="button"
      data-testid="previous-marker"
      aria-label={`${previousCopy.pin}: ${pin.name} · ${pin.result} · ${pin.context}`}
      class:selected={pin.id === selectedId || pin.id === active}
      style:left={`${position.x}px`}
      style:top={`${position.y}px`}
      style:color={pin.ink}
      style:background-color={pin.fill}
      onpointerenter={() => (active = pin.id)}
      onpointerleave={(event) => {
        if (event.pointerType === 'mouse') active = null;
      }}
      onfocus={() => (active = pin.id)}
      onblur={() => (active = null)}
      onclick={() => (active = pin.id)}>{pin.name.slice(0, 1).toUpperCase()}</button
    >
  {/each}
  {#if detail}
    <div
      class="hint"
      role="tooltip"
      data-testid="previous-tooltip"
      style:left={`clamp(calc(var(--hint-width) / 2 + 6px), ${detail.position.x}px, calc(100% - var(--hint-width) / 2 - 6px))`}
      style:top={detail.position.y < height / 2 ? `${detail.position.y + 20}px` : undefined}
      style:bottom={detail.position.y >= height / 2
        ? `${height - detail.position.y + 20}px`
        : undefined}
    >
      <strong>{detail.pin.name} · {detail.pin.result}</strong>
      <span>{detail.pin.context}</span>
    </div>
  {/if}
</div>

<style>
  .overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
    --hint-width: min(19rem, calc(100% - 12px));
  }
  button {
    position: absolute;
    transform: translate(-50%, -50%);
    pointer-events: auto;
    cursor: pointer;
    padding: 0;
    min-height: 0;
    width: 26px;
    height: 26px;
    opacity: 0.64;
    border: 2px dashed var(--asphalt-900);
    border-radius: 50%;
    font-size: var(--text-xs);
    font-weight: 700;
  }
  .selected {
    opacity: 0.9;
    outline: 2px solid var(--asphalt-900);
    outline-offset: 2px;
  }
  .hint {
    position: absolute;
    z-index: 6;
    display: grid;
    gap: var(--sp-1);
    width: var(--hint-width);
    margin-left: calc(var(--hint-width) / -2);
    padding: var(--sp-2) var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: var(--asphalt-900);
    color: var(--paper-dim);
    font-size: var(--text-xs);
    line-height: 1.3;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
  }
  strong {
    color: var(--paper);
  }
</style>
