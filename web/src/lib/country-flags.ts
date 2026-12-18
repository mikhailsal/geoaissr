import { REGION_COUNTRIES } from '$shared/regions';
import northernCyprus from '../components/flags/cyn.svg';
import somaliland from '../components/flags/sol.svg';

// Emit individual assets so the browser only downloads flags that are shown.
const assets = import.meta.glob<string>(
  '../../../node_modules/flag-icons/flags/4x3/[a-z][a-z].svg',
  {
    query: '?url&no-inline',
    import: 'default',
    eager: true,
    exhaustive: true,
  },
);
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

export function countryFlag(name: string): string | undefined {
  return byName.get(name);
}
