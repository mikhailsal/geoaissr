<script lang="ts">
  import { frameMeter, watchFrames } from '../lib/orbit/frame-meter.svelte';

  $effect(() => {
    if (frameMeter.enabled) return watchFrames();
  });
  const reading = $derived(frameMeter.reading);
</script>

<!--
  The version doubles as the switch of the frame meter: a check for slow avatars.
  data-diagnostic keeps the focus off it when the lobby opens: StageLoading hands the focus
  to the first lobby control, and this switch stands before all of them.
-->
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
  <small class="frames" title="Кадров в секунду: самая медленная фигура и страница">
    <span class="label">фигуры</span>
    <b class:slow={reading?.slow}>{reading?.figures ?? '—'}</b>
    <span aria-hidden="true">/</span>
    <span class="label">страница</span>
    <b>{reading?.page ?? '—'}</b> к/с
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
  .version::after {
    content: '';
    position: absolute;
    inset: calc((1em - var(--control-h)) / 2) calc(-1 * var(--sp-2));
  }
  @media (hover: hover) {
    .version:hover {
      color: var(--paper);
    }
  }
  /* Below the wordmark, outside the header row: the reading must not push the lobby controls. */
  .frames {
    position: absolute;
    z-index: 1;
    top: 100%;
    left: 0;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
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
    .frames {
      position: static;
    }
    .label {
      display: none;
    }
  }
</style>
