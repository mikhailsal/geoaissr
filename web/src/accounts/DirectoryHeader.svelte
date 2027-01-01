<script lang="ts">
  import { shellText } from '../i18n/shell';
  import { Gamepad2 } from '@lucide/svelte';
  import AppHeader from '../components/AppHeader.svelte';
  import StatisticsButton from '../components/StatisticsButton.svelte';
  import HeaderProfile from './HeaderProfile.svelte';

  let { onStats }: { onStats: () => void } = $props();
</script>

<AppHeader>
  <h1><Gamepad2 size={20} aria-hidden="true" />{shellText.rooms}</h1>
  <StatisticsButton onclick={onStats} />
  <HeaderProfile directory />
</AppHeader>

<style>
  h1 {
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: var(--sp-2);
    margin: 0 auto 0 0;
    padding: 3px var(--sp-3) 0;
    border-bottom: 3px solid var(--paint);
    font-size: var(--text-base);
    font-weight: 600;
  }
  @media (max-width: 900px) {
    h1 {
      position: absolute;
      clip-path: inset(50%);
      width: 1px;
      height: 1px;
      overflow: hidden;
      padding: 0;
    }
  }
</style>
