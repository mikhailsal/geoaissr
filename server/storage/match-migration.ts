import { archivedCountryName } from '../../shared/legacy-countries.ts';
import { upgradeLegacyMatchRecord } from '../../shared/legacy-matches.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';

/** Only a single land match can rescue an unknown label; never infer from nearby coasts. */
export function normalizeMatch(raw: unknown): unknown {
  return upgradeLegacyMatchRecord(raw, (target) => {
    const id = uniquePinCountryId(target);
    return id ? archivedCountryName(id) : undefined;
  });
}
