<script lang="ts">
  import { ChartNoAxesColumn, Compass, Gamepad2 } from '@lucide/svelte';
  import { RU } from '../i18n/ru';
  import type { Account } from './api';
  import Settings from './Settings.svelte';

  let { account, onStats }: { account: Account; onStats: () => void } = $props();
</script>

<header>
  <div class="bar">
    <div class="brand">
      <Compass size={36} aria-hidden="true" color="var(--paint)" />
      <strong>{RU.appName}</strong>
      <small title="Версия игры">v{import.meta.env.APP_VERSION}</small>
    </div>
    <h1><Gamepad2 size={20} aria-hidden="true" />Комнаты</h1>
    <button class="stats" aria-label="Статистика" title="Статистика" onclick={onStats}>
      <ChartNoAxesColumn size={20} aria-hidden="true" /><span>Статистика</span>
    </button>
    <Settings {account} />
  </div>
</header>

<style>
  header {
    background: var(--asphalt-800);
    border-bottom: 1px solid var(--line);
  }
  .bar,
  .brand,
  h1,
  .stats {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
  }
  .bar {
    width: var(--directory-width);
    min-height: 84px;
    margin: auto;
    gap: var(--sp-6);
  }
  .brand {
    margin-right: var(--sp-8);
    gap: var(--sp-2);
  }
  .brand strong {
    font: 750 26px/1.2 var(--font-display);
    letter-spacing: -0.055em;
    padding-bottom: 4px;
  }
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  h1,
  .stats {
    margin: 0;
    gap: var(--sp-2);
    font-size: var(--text-base);
    padding: 0 var(--sp-3);
  }
  h1 {
    align-self: stretch;
    border-bottom: 3px solid var(--paint);
    padding-top: 3px;
    font-weight: 600;
  }
  .stats {
    margin-right: auto;
    border: 0;
    background: transparent;
    font-weight: 500;
    border-radius: var(--radius-sm);
  }
  .stats:hover {
    background: var(--asphalt-700);
  }
  @media (max-width: 1160px) {
    .bar {
      gap: var(--sp-2);
    }
    .brand {
      margin-right: var(--sp-3);
    }
    .brand strong {
      font-size: 22px;
    }
  }
  @media (max-width: 900px) {
    .bar {
      min-height: 68px;
    }
    .brand {
      margin-right: auto;
      gap: 6px;
    }
    .stats {
      margin: 0;
    }
    h1 {
      position: absolute;
      clip-path: inset(50%);
      width: 1px;
      height: 1px;
      overflow: hidden;
      padding: 0;
    }
  }
  @media (max-width: 740px) {
    .bar {
      gap: 0;
    }
    .stats span {
      display: none;
    }
    .brand :global(svg) {
      width: 28px;
    }
    .brand strong {
      font-size: 19px;
    }
    small {
      font-size: 12px;
    }
  }
  @media (max-width: 390px) {
    .brand strong {
      font-size: 16px;
    }
    .brand :global(svg) {
      width: 22px;
    }
    .brand {
      gap: 4px;
    }
  }
</style>
