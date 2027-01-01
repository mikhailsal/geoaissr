import { upgradeCountry, type TargetCountry } from './legacy-countries.ts';

/**
 * Version 1 kept the airports map among the regions. Used for the settings file and for match
 * records: both stored `region` the same way.
 */
export function splitLegacyRegion(region: unknown): { map: string; region: unknown } {
  return region === 'airports' ? { map: 'airports', region: 'world' } : { map: 'standard', region };
}

/** Version 2 added the map. The version 3 domain model uses canonical English country names. */
export const MATCH_RECORD_VERSION = 3;

/** Adapt only the versioned fields. Preflight must still see every other stored key. */
export function upgradeLegacyMatchRecord(raw: unknown, atTarget?: TargetCountry): unknown {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('version' in raw) ||
    !('rounds' in raw) ||
    !Array.isArray(raw.rounds)
  )
    return raw;
  if (raw.version === MATCH_RECORD_VERSION) {
    // Never let the object schema silently discard a stale or conflicting name.
    return raw.rounds.some((r: unknown) => r && typeof r === 'object' && 'countryNameRu' in r)
      ? null
      : raw;
  }
  if (raw.version !== 1 && raw.version !== 2) return raw;
  if (raw.version === 1 && 'map' in raw) return null;
  return {
    ...raw,
    ...(raw.version === 1 ? splitLegacyRegion('region' in raw ? raw.region : undefined) : {}),
    version: MATCH_RECORD_VERSION,
    rounds: raw.rounds.map((round: unknown) => upgradeCountry(round, atTarget)),
  };
}
