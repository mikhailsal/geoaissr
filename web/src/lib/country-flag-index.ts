import { REGION_COUNTRIES } from '../../../shared/regions';

/** Key flags by the exact names used by the server, never by translated or fuzzy labels. */
export function countryFlagIndex(flags: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const byName = new Map<string, string>();
  const countries = new Map(REGION_COUNTRIES.map(({ iso, name }) => [iso, name]));
  const territories = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  for (const [iso, url] of flags) {
    const name = countries.get(iso) ?? (/^[A-Z]{2}$/.test(iso) ? territories.of(iso) : undefined);
    if (name) byName.set(name, url);
  }
  return byName;
}
