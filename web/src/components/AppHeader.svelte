<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Compass } from '@lucide/svelte';
  import { UI } from '../i18n/messages';
  import VersionMeter from './VersionMeter.svelte';

  let { children }: { children: Snippet } = $props();
</script>

<header>
  <div class="bar">
    <div class="brand">
      <Compass size={32} aria-hidden="true" color="var(--paint)" />
      <strong>{UI.appName}</strong>
      <VersionMeter />
    </div>
    {@render children()}
  </div>
</header>

<style>
  header {
    background: var(--asphalt-800);
    flex: none;
    position: relative;
    z-index: 20;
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
    min-height: 72px;
    padding-block: var(--sp-1);
  }
  .bar :global(.btn:not(.panel *, .account-card *):not(.btn-danger)) {
    background: transparent;
    border-color: transparent;
    color: var(--paper);
    padding-inline: var(--sp-2);
    font-weight: 500;
  }
  .bar :global(.btn:not(.panel *, .account-card *):hover:not(:disabled)) {
    background: var(--asphalt-700);
  }
  .bar :global(.host-menu-bar) {
    margin-left: var(--sp-1);
  }
  .brand {
    margin-inline-end: auto;
  }
  strong {
    font: 750 clamp(17px, 2vw, 24px)/1.2 var(--font-display);
    letter-spacing: -0.04em;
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
  }
  @media (max-width: 740px) {
    .bar {
      column-gap: 0;
      width: calc(100% - 16px);
      padding-block: var(--sp-2);
      min-height: 60px;
      row-gap: 0;
    }
    .bar :global(.btn:not(.panel *, .account-card *)) {
      padding-inline: 0;
      min-width: var(--control-h);
    }
    .bar :global(.host-menu-bar) {
      gap: 0;
      margin-left: 0;
    }
    .bar:has(:global(.host-menu-bar)) .brand {
      flex-basis: 100%;
      justify-content: center;
    }
    .bar:has(:global(.host-menu-bar)) {
      justify-content: center;
    }
    .bar:has(:global(.host-menu-bar)) .brand :global(button) {
      min-height: 32px;
    }
    .bar:has(:global(.host-menu-bar)) :global(.host-menu-bar) {
      flex-wrap: nowrap;
    }
    .bar:has(:global(.host-menu-bar)) :global(.fake-pill) {
      display: none;
    }
    .bar:has(:global(.host-menu-bar)) :global(.copy-btn span) {
      position: absolute;
      clip-path: inset(50%);
      width: 1px;
      height: 1px;
      overflow: hidden;
    }
    .bar:has(:global(.host-menu-bar)) :global(.copy-btn) {
      width: var(--control-h);
    }

    .brand {
      gap: var(--sp-1);
    }
    .brand :global(svg) {
      width: 23px;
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
