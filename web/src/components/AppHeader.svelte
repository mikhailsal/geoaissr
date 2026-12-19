<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Compass } from '@lucide/svelte';
  import { RU } from '../i18n/ru';
  import VersionMeter from './VersionMeter.svelte';

  let { game = false, children }: { game?: boolean; children: Snippet } = $props();
</script>

<header class:game>
  <div class="bar">
    <div class="brand">
      <Compass size={32} aria-hidden="true" color="var(--paint)" />
      <strong>{RU.appName}</strong>
      {#if game}<VersionMeter />{:else}<small title="Версия игры"
          >v{import.meta.env.APP_VERSION}</small
        >{/if}
    </div>
    {@render children()}
  </div>
</header>

<style>
  header {
    background: var(--asphalt-800);
    border-bottom: 1px solid var(--line);
  }
  .bar,
  .brand {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
  }
  .bar {
    width: var(--page-width);
    margin-inline: auto;
    min-height: 84px;
    column-gap: clamp(var(--sp-2), 1.6vw, var(--sp-6));
  }
  .game .bar {
    width: 100%;
    min-height: 0;
    padding: var(--sp-2) var(--sp-3);
  }
  .brand {
    margin-inline-end: auto;
  }
  strong {
    font: 750 clamp(17px, 2vw, 24px)/1.2 var(--font-display);
    letter-spacing: -0.055em;
  }
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  @media (min-width: 901px) {
    .bar:has(> :global(h1)) .brand {
      margin-inline-end: var(--sp-3);
    }
  }
  @media (max-width: 900px) {
    .bar {
      min-height: 68px;
    }
    .game .bar {
      padding-inline: 0;
    }
  }
  @media (max-width: 740px) {
    .bar {
      column-gap: 0;
    }
    .brand {
      gap: var(--sp-1);
    }
    .brand :global(svg) {
      width: 23px;
    }
    small {
      font-size: 12px;
    }
  }
  @media (max-width: 390px) {
    strong {
      font-size: 16px;
    }
  }
  @media (max-width: 350px) {
    .brand :global(svg) {
      display: none;
    }
  }
</style>
