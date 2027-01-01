<script lang="ts">
  import { menuText } from '../i18n/shell';
  import { frameMeter } from '../lib/orbit/frame-meter.svelte';

  let { showFigures = false }: { showFigures?: boolean } = $props();
  const hintId = $props.id();
  const reading = $derived(frameMeter.reading);
</script>

<!--
  data-diagnostic lets StageLoading move focus to the first lobby control after the version.
-->
<button
  type="button"
  class="version"
  class:figures={showFigures}
  data-diagnostic
  title={menuText.version}
  aria-pressed={frameMeter.enabled}
  aria-describedby={hintId}
  onclick={() => {
    frameMeter.toggle();
  }}>v{import.meta.env.APP_VERSION}</button
>
<span id={hintId} hidden>{menuText.toggleMeter}</span>
{#if frameMeter.enabled}
  <small
    class="frames"
    class:figures={showFigures}
    title={showFigures ? menuText.figureRate : menuText.pageRate}
  >
    {#if showFigures}
      <span class="label">{menuText.figures}</span>
      <b class:slow={reading?.slow}>{reading?.figures ?? '—'}</b>
      <span aria-hidden="true">/</span>
      <span class="label">{menuText.page}</span>
    {/if}
    <b>{reading?.page ?? '—'}</b>
    {menuText.fps}
  </small>
{/if}

<style>
  .version,
  .frames {
    color: var(--paper-dim);
    font-size: 0.75rem;
  }
  .version {
    position: relative;
    padding: 0;
    border: 0;
    background: none;
    font-family: inherit;
  }
  /* The label stays text-sized; the touch target around it is a full control. */
  .version.figures::after {
    content: '';
    position: absolute;
    inset: calc((1em - var(--control-h)) / 2) calc(-1 * var(--sp-2));
  }
  .version:not(.figures) {
    min-height: var(--control-h);
    min-width: 24px;
  }
  @media (hover: hover) {
    .version:hover {
      color: var(--paper);
    }
  }
  .frames {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .frames:not(.figures) {
    margin-inline-start: var(--sp-2);
  }
  /* Below the wordmark, outside the header row: the reading must not push the lobby controls. */
  .frames.figures {
    position: absolute;
    z-index: 1;
    top: 100%;
    left: 0;
  }
  .frames b {
    color: var(--paper);
    font-weight: 600;
  }
  .frames b.slow {
    color: var(--signal);
  }
  /* An upright phone has the stage pager there, and room beside the version. */
  @media (max-width: 700px) and (orientation: portrait) {
    .frames.figures {
      position: static;
    }
    .label {
      display: none;
    }
  }
</style>
