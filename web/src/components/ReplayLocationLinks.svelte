<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { buildStreetViewUrl } from '../lib/maps-loader';

  let { lat, lng }: { lat: number; lng: number } = $props();
</script>

<div class="links">
  <a href={buildStreetViewUrl(lat, lng)} target="_blank" rel="noopener noreferrer">
    Панорама <ExternalLink size={14} aria-hidden="true" />
  </a>
  <a
    href={`https://earth.google.com/web/search/${lat},${lng}/`}
    target="_blank"
    rel="noopener noreferrer"
  >
    Google Earth <ExternalLink size={14} aria-hidden="true" />
  </a>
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
