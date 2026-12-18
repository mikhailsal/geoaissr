<script lang="ts">
  import type { NmpzFrameView } from '../../../shared/nmpz';
  import { RU } from '../i18n/ru';

  let {
    frame,
    covered,
    onload,
  }: {
    frame: NmpzFrameView;
    covered: boolean;
    onload: () => void;
  } = $props();
  let dpr = $state(1);
  let loadAttempt = $state(0);
  let failed = $state(false);

  function retry(): void {
    failed = false;
    loadAttempt += 1;
  }

  // Browser zoom and switching displays may change DPR without changing the window bounds.
  $effect(() => {
    dpr = window.devicePixelRatio || 1;
    const query = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const update = () => {
      dpr = window.devicePixelRatio || 1;
    };
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  });
</script>

<div class="frame" class:covered>
  {#key loadAttempt}
    <img
      src={frame.url}
      alt={RU.round.nmpzFrame}
      draggable="false"
      {onload}
      onerror={() => {
        failed = true;
      }}
      width={frame.width}
      height={frame.height}
      style:width={`min(${frame.width / dpr}px, 100vw, ${(100 * frame.width) / frame.height}dvh)`}
    />
  {/key}
</div>

{#if failed}
  <div class="retry-panel panel">
    <p role="alert">{RU.round.nmpzDownloadError}</p>
    <button type="button" class="btn" onclick={retry}>{RU.round.nmpzDownloadRetry}</button>
  </div>
{/if}

<style>
  .frame {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    user-select: none;
  }
  .retry-panel {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 25;
    max-width: calc(100vw - 2 * var(--sp-4));
    padding: var(--sp-4);
    text-align: center;
  }
  .retry-panel p {
    margin: 0 0 var(--sp-3);
  }
  .covered {
    visibility: hidden;
  }
  img {
    display: block;
    height: auto;
  }
</style>
