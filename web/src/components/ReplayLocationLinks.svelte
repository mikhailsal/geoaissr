<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { buildStreetViewUrl } from '../lib/maps-loader';

  let { lat, lng }: { lat: number; lng: number } = $props();

  const links = $derived([
    { label: 'Панорама', href: buildStreetViewUrl(lat, lng) },
    { label: 'Google Earth', href: `https://earth.google.com/web/search/${lat},${lng}/` },
    {
      label: 'Топокарта',
      href: `https://mapy.com/fnc/v1/showmap?mapset=outdoor&center=${lng},${lat}&zoom=12&marker=true`,
    },
    {
      label: 'Растительность',
      href: `https://livingatlas.arcgis.com/landcoverexplorer/#mapCenter=${encodeURIComponent(`${lng},${lat},11`)}`,
    },
  ]);
</script>

<div class="links">
  {#each links as { label, href } (label)}
    <a {href} target="_blank" rel="noopener noreferrer">
      {label}
      <ExternalLink size={14} aria-hidden="true" />
    </a>
  {/each}
</div>

<style>
  .links {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--sp-3);
  }
  a {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--control-h);
    color: var(--paper);
  }
</style>
