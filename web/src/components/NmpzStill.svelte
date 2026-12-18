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
  <img
    src={frame.url}
    alt={RU.round.nmpzFrame}
    draggable="false"
    {onload}
    width={frame.width}
    height={frame.height}
    style:width={`min(${frame.width / dpr}px, 100vw, ${(100 * frame.width) / frame.height}dvh)`}
  />
</div>

<style>
  .frame {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
    user-select: none;
  }
  .covered {
    visibility: hidden;
  }
  img {
    display: block;
    height: auto;
  }
</style>
