<script lang="ts">
  import { Image, Map, Navigation, Layers } from '@lucide/svelte';
  import type { QuotaMetricView } from '$shared/protocol';

  let { kind, metric }: { kind: 'static' | 'pano' | 'map' | 'tiles'; metric: QuotaMetricView } =
    $props();
  const names = {
    static: 'Static Street View',
    pano: 'Dynamic Pano',
    map: 'Maps JS',
    tiles: 'Street View Tiles',
  };
  let root: HTMLDivElement;
  let hovering = $state(false);
  let focused = $state(false);
  let pinned = $state(false);
  let dismissed = $state(false);
  let open = $derived(!dismissed && (hovering || focused || pinned));
  let verdict = $derived(
    metric.used >= metric.ceiling
      ? 'Лимит исчерпан'
      : metric.status === 'danger'
        ? `Риск превышения (~${metric.projectedMonth} / ${metric.ceiling})`
        : metric.status === 'warn'
          ? `На грани лимита (~${metric.projectedMonth} / ${metric.ceiling})`
          : `Укладываемся в месяц (~${metric.projectedMonth} / ${metric.ceiling})`,
  );

  function showDetails(panel: HTMLDivElement) {
    function position() {
      const anchor = root.getBoundingClientRect();
      const { width, height } = panel.getBoundingClientRect();
      const margin = 8;
      const right = document.documentElement.clientWidth - margin;
      const bottom = document.documentElement.clientHeight - margin;
      const left = anchor.left + (anchor.width - width) / 2;
      const above = anchor.top - margin;
      const below = bottom - anchor.bottom;
      const top = below >= height || below >= above ? anchor.bottom : anchor.top - height;
      panel.style.left = `${Math.max(margin, Math.min(left, right - width))}px`;
      panel.style.top = `${Math.max(margin, Math.min(top, bottom - height))}px`;
    }

    panel.showPopover();
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    observer.observe(root);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return {
      destroy() {
        observer.disconnect();
        window.removeEventListener('resize', position);
        window.removeEventListener('scroll', position, true);
      },
    };
  }

  function dismiss() {
    pinned = false;
    dismissed = true;
  }

  function handlePointerDown(event: PointerEvent) {
    if (!root.contains(event.target as Node)) dismiss();
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
  }
</script>

<svelte:document onpointerdown={handlePointerDown} onkeydown={handleKeyDown} />

<div
  class="metric"
  role="group"
  aria-label={names[kind]}
  bind:this={root}
  onpointerenter={(event) => {
    if (event.pointerType === 'mouse') {
      hovering = true;
      dismissed = false;
    }
  }}
  onpointerleave={(event) => {
    if (event.pointerType === 'mouse') hovering = false;
  }}
>
  <button
    type="button"
    class:ok={metric.status === 'ok'}
    class:warn={metric.status === 'warn'}
    class:danger={metric.status === 'danger'}
    aria-label={`${names[kind]}: ${metric.percent}%`}
    aria-expanded={open}
    aria-controls="quota-{kind}"
    onfocus={() => {
      focused = true;
      dismissed = false;
    }}
    onblur={() => {
      focused = false;
    }}
    onclick={() => {
      if (pinned) dismiss();
      else {
        pinned = true;
        dismissed = false;
      }
    }}
  >
    <span class="reading">
      {#if kind === 'static'}<Image size={17} aria-hidden="true" />
      {:else if kind === 'pano'}<Navigation size={17} aria-hidden="true" />
      {:else if kind === 'tiles'}<Layers size={17} aria-hidden="true" />
      {:else}<Map size={17} aria-hidden="true" />{/if}
      <span>{metric.percent}%</span>
    </span>
    <meter
      aria-label={names[kind]}
      min="0"
      max={metric.ceiling}
      value={Math.min(metric.used, metric.ceiling)}
    ></meter>
  </button>
  {#if open}
    <div
      class="details"
      popover="manual"
      use:showDetails
      id="quota-{kind}"
      role="region"
      aria-label={names[kind]}
    >
      <strong>{names[kind]}</strong>
      <span>{metric.used} / {metric.ceiling}</span>
      {#if metric.used > 0}
        <span>~{metric.dailyAvg} / сутки</span>
        <span>{verdict}</span>
      {/if}
    </div>
  {/if}
</div>

<style>
  .metric {
    min-width: 72px;
  }
  button {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--sp-1);
    width: 100%;
    min-height: var(--control-h);
    padding: var(--sp-1) 0;
    background: transparent;
    border: 0;
    border-radius: 0;
    font: inherit;
  }
  .reading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-2);
  }
  meter {
    appearance: none;
    width: 100%;
    height: 4px;
    background: var(--line);
    border: 0;
    border-radius: var(--radius-sm);
  }
  meter::-webkit-meter-bar {
    background: var(--line);
    border: 0;
    box-shadow: none;
  }
  meter::-webkit-meter-optimum-value {
    background: currentColor;
  }
  meter::-moz-meter-bar {
    background: currentColor;
  }
  .ok {
    color: var(--ok);
  }
  .warn {
    color: var(--paint);
  }
  .danger {
    color: var(--signal);
  }
  .details {
    position: fixed;
    inset: auto;
    margin: 0;
    max-height: calc(100dvh - 16px);
    overflow: auto;
    width: max-content;
    max-width: min(240px, 75vw);
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
    padding: var(--sp-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--asphalt-800);
    color: var(--paper);
    box-shadow: var(--shadow-panel);
  }
</style>
