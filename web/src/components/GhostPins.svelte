<script lang="ts">
  import type { FakeMapMarker } from '../lib/fake-canvas';
  import { layoutGhostPins, type Project } from '../lib/previous-pins';

  let {
    markers,
    project,
    onSelect,
    offline = false,
  }: {
    markers: readonly FakeMapMarker[];
    project: Project;
    onSelect: (id: string) => void;
    offline?: boolean;
  } = $props();

  let width = $state(0);
  let height = $state(0);
  const points = $derived(layoutGhostPins(markers, project, width, height, offline));
</script>

<div class="overlay" bind:clientWidth={width} bind:clientHeight={height}>
  <svg width="100%" height="100%" aria-hidden="true">
    {#each points as { pin, anchor, position } (pin.id)}
      {#if position !== anchor}
        <line
          data-testid="ghost-leader"
          x1={anchor.x}
          y1={anchor.y}
          x2={position.x}
          y2={position.y}
          stroke={pin.fillHex}
          stroke-width="2"
        />
      {/if}
    {/each}
  </svg>
  {#each points as { pin, position } (pin.id)}
    <button
      type="button"
      data-testid="ghost-marker"
      title={pin.label}
      aria-label={pin.label}
      aria-pressed={pin.selected}
      style:left={`${position.x}px`}
      style:top={`${position.y}px`}
      style:color={pin.inkHex}
      style:background-color={pin.fillHex}
      onclick={() => {
        onSelect(pin.id);
      }}>{pin.label.slice(0, 1).toUpperCase()}</button
    >
  {/each}
</div>

<style>
  .overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  button {
    position: absolute;
    transform: translate(-50%, -50%);
    pointer-events: auto;
    cursor: pointer;
    padding: 0;
    min-height: 0;
    width: 22px;
    height: 22px;
    border: 2px solid var(--asphalt-900);
    border-radius: 50%;
    font: 700 11px/1 sans-serif;
  }
  button[aria-pressed='true'] {
    width: 28px;
    height: 28px;
    border-color: var(--paper);
  }
</style>
