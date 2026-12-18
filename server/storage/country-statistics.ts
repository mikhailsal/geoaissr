import { REGION_COUNTRIES } from '../../shared/regions.ts';
import type { ArchivedAnswer } from '../../shared/storage-schemas.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';

const names = new Map(REGION_COUNTRIES.map((country) => [country.id, country.nameRu]));
const territories = new Intl.DisplayNames('ru', { type: 'region', fallback: 'none' });

/** Only the final answer and a recorded miss can establish a country confusion. */
export function countMixup(
  counts: Map<string, number>,
  target: string,
  answer: ArchivedAnswer,
): void {
  const { lat, lng, correctCountry, distanceKm } = answer;
  if (correctCountry !== false || distanceKm === null || lat === null || lng === null) return;
  const id = uniquePinCountryId({ lat, lng });
  if (!id) return;
  const country = id.startsWith('iso:') ? territories.of(id.slice(4)) : names.get(id);
  if (country && country !== target) counts.set(country, (counts.get(country) ?? 0) + 1);
}
