<script lang="ts">
  import { stats } from '../i18n/statistics';

  import { ExternalLink } from '@lucide/svelte';
  import { buildStreetViewUrl } from '../lib/maps-loader';

  let { lat, lng }: { lat: number; lng: number } = $props();

  const center = $derived(`${lng},${lat}`);
  const links = $derived([
    { label: stats.panorama, href: buildStreetViewUrl(lat, lng) },
    { label: 'Google Earth', href: `https://earth.google.com/web/search/${lat},${lng}/` },
    {
      label: stats.topo,
      href: `https://mapy.com/fnc/v1/showmap?mapset=outdoor&center=${center}&zoom=4&marker=true`,
    },
    {
      label: stats.vegetation,
      href: `https://www.arcgis.com/apps/mapviewer/index.html?layers=cfcb7609de5f478eb7666240902d4d3d&center=${center}&level=4&marker=${center}`,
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
    column-gap: var(--location-link-gap, var(--sp-3));
  }
  a {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--control-h);
    font-size: var(--text-xs);
    color: var(--paper-dim);
    text-underline-offset: 0.2em;
  }
  a:hover {
    color: var(--paper);
  }
</style>
