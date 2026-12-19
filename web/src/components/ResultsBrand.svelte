<script lang="ts">
  import { Compass } from '@lucide/svelte';
  import { RU } from '../i18n/ru';
  import VersionMeter from './VersionMeter.svelte';
  let { diagnostic = true }: { diagnostic?: boolean } = $props();
</script>

<div class="brand">
  <Compass size={32} aria-hidden="true" color="var(--paint)" />
  <strong>{RU.appName}</strong>
  {#if diagnostic}<VersionMeter />{:else}<small>v{import.meta.env.APP_VERSION}</small>{/if}
</div>

<style>
  .brand {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    flex-wrap: wrap;
  }
  strong {
    font: 750 clamp(17px, 2vw, 24px)/1.2 var(--font-display);
    letter-spacing: -0.055em;
  }
  small {
    color: var(--paper-dim);
    font-size: var(--text-xs);
  }
  @media (max-width: 540px) {
    .brand {
      gap: var(--sp-1);
    }
    .brand :global(svg) {
      width: 23px;
    }
  }
</style>
