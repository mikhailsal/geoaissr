<script lang="ts">
  import { stats } from '../i18n/statistics';

  let {
    tab = $bindable(),
    showProfile,
    showBot,
  }: { tab: 'appearance' | 'profile' | 'bot'; showProfile: boolean; showBot: boolean } = $props();
</script>

<nav aria-label={stats.characterSections}>
  <button type="button" aria-pressed={tab === 'appearance'} onclick={() => (tab = 'appearance')}
    >{stats.wardrobe}</button
  >
  {#if showProfile}<button
      type="button"
      aria-pressed={tab === 'profile'}
      onclick={() => (tab = 'profile')}>{stats.profile}</button
    >{/if}
  {#if showBot}<button type="button" aria-pressed={tab === 'bot'} onclick={() => (tab = 'bot')}
      >{stats.aiSettings}</button
    >{/if}
</nav>

<style>
  nav {
    display: flex;
    gap: var(--sp-1);
    margin-left: auto;
    align-items: center;
  }
  nav button {
    padding: 0 var(--sp-2);
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    color: var(--paper-dim);
    background: var(--asphalt-800);
    font: inherit;
    font-size: var(--text-xs);
  }
  nav [aria-pressed='true'] {
    color: var(--paper);
    background: var(--orbit-plate);
    border-color: var(--orbit-aqua);
  }
</style>
