<script lang="ts">
  import { frameMeter } from '../lib/orbit/frame-meter.svelte';

  let { showFigures = false }: { showFigures?: boolean } = $props();
  const reading = $derived(frameMeter.reading);
</script>

<!--
  data-diagnostic lets StageLoading move focus to the first lobby control after the version.
-->
<span class="meter" class:figures={showFigures}>
  <button
    type="button"
    class="version"
    data-diagnostic
    title="Версия игры"
    aria-pressed={frameMeter.enabled}
    aria-describedby="frame-meter-hint"
    onclick={() => {
      frameMeter.toggle();
    }}>v{import.meta.env.APP_VERSION}</button
  >
  <span id="frame-meter-hint" hidden>Показать или скрыть счётчик кадров</span>
  {#if frameMeter.enabled}
    <small
      class="frames"
      title={showFigures
        ? 'Кадров в секунду: самая медленная фигура и страница'
        : 'Кадров в секунду: страница'}
    >
      {#if showFigures}
        <span class="label">фигуры</span>
        <b class:slow={reading?.slow}>{reading?.figures ?? '—'}</b>
        <span aria-hidden="true">/</span>
        <span class="label">страница</span>
      {/if}
      <b>{reading?.page ?? '—'}</b> к/с
    </small>
  {/if}
</span>

<style>
  .meter {
    display: inline-flex;
    align-items: baseline;
    gap: var(--sp-2);
  }
  .figures {
    display: contents;
  }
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
  .figures .version::after {
    content: '';
    position: absolute;
    inset: calc((1em - var(--control-h)) / 2) calc(-1 * var(--sp-2));
  }
  .meter:not(.figures) .version {
    min-height: 24px;
    min-width: 24px;
  }
  @media (hover: hover) {
    .version:hover {
      color: var(--paper);
    }
  }
  /* Below the wordmark, outside the header row: the reading must not push the lobby controls. */
  .frames {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .figures .frames {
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
    .figures .frames {
      position: static;
    }
    .label {
      display: none;
    }
  }
</style>
