import { archivedCountryName } from '../../shared/legacy-countries.ts';
import type { ArchivedAnswer } from '../../shared/storage-schemas.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';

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
  const country = archivedCountryName(id);
  if (country && country !== target) counts.set(country, (counts.get(country) ?? 0) + 1);
}
