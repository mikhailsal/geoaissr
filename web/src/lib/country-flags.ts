import { countryFlagIndex } from './country-flag-index';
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
for (const [path, url] of Object.entries(assets)) {
  flags.set(path.slice(-6, -4).toUpperCase(), url);
}
const byName = countryFlagIndex(flags);

export function countryFlag(name: string): string | undefined {
  return byName.get(name);
}
