<script lang="ts">
  import { countryLabel } from '../i18n/geography';
  import { countryFlag } from '../lib/country-flags';

  let { name }: { name: string } = $props();
  const flag = $derived(countryFlag(name));
</script>

{#if flag}<img data-country-flag src={flag} alt="" width="24" height="18" />{/if}{countryLabel(
  name,
)}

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
