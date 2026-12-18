<script module lang="ts">
  import { REGION_COUNTRIES } from '$shared/regions';
  import northernCyprus from './flags/cyn.svg';
  import somaliland from './flags/sol.svg';

  // Emit individual assets so the browser only downloads flags that are shown.
  const assets = import.meta.glob<string>('../../../node_modules/flag-icons/flags/4x3/??.svg', {
    query: '?url&no-inline',
    import: 'default',
    eager: true,
    exhaustive: true,
  });
  const flags = new Map<string, string>([
    ['CYN', northernCyprus],
    ['SOL', somaliland],
  ]);
  const names = new Intl.DisplayNames(['ru'], { type: 'region' });
  const byName = new Map<string, string>();
  for (const [path, url] of Object.entries(assets)) {
    const iso = path.slice(-6, -4).toUpperCase();
    flags.set(iso, url);
    // Point maps also reach territories outside the polygon dataset.
    byName.set(names.of(iso) ?? iso, url);
  }
  for (const country of REGION_COUNTRIES) {
    const url = flags.get(country.iso);
    if (url) byName.set(country.nameRu, url);
  }
</script>

<script lang="ts">
  let { name }: { name: string } = $props();
  const flag = $derived(byName.get(name));
</script>

{#if flag}<img src={flag} alt="" width="24" height="18" />{/if}{name}

<style>
  img {
    display: inline-block;
    width: 1.25em;
    height: 0.9375em;
    margin-inline-end: 0.35em;
    vertical-align: -0.12em;
    border-radius: 0.12em;
    outline: 1px solid color-mix(in srgb, currentColor 20%, transparent);
    outline-offset: -1px;
  }
</style>
