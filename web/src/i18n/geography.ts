import { legacyCountryLabel } from '../../../shared/legacy-countries';
import { MAP_LABELS_RU, type MapId } from '../../../shared/maps';
import { AREA_REGION_IDS, type AreaRegionId, type RegionId } from '../../../shared/region-ids';
import { AREA_REGION_LABELS, getRegionLabel } from '../../../shared/regions';
import { language } from './locale';

const russianAreas: Record<AreaRegionId, string> = {
  world: 'Весь мир',
  europe: 'Европа',
  asia: 'Азия',
  north_america: 'Северная Америка',
  south_america: 'Южная Америка',
  africa: 'Африка',
  oceania: 'Океания',
};

const englishMaps: Record<MapId, string> = {
  standard: 'Standard',
  wild: 'Wilderness',
  cities: 'Cities',
  megacities: 'Megacities',
  capitals: 'Capitals',
  airports: 'World Airports',
  highlands: 'Highlands',
  north: 'North',
  retro: 'Retro',
  dejavu: 'Déjà Vu',
};

// CountryName also renders the canonical area names returned by getRegionLabel.
const areasByName = new Map(
  AREA_REGION_IDS.map((id) => [AREA_REGION_LABELS[id], russianAreas[id]]),
);

export function geographyLabels(lang: typeof language) {
  const maps = new Map(Object.entries(lang === 'ru' ? MAP_LABELS_RU : englishMaps));

  function countryLabel(name: string): string {
    if (lang === 'en') return name;
    return areasByName.get(name) ?? legacyCountryLabel(name);
  }

  function regionLabel(region: RegionId): string {
    return countryLabel(getRegionLabel(region));
  }

  function mapLabel(map: MapId): string {
    return maps.get(map) ?? map;
  }

  return { countryLabel, regionLabel, mapLabel };
}

export const { countryLabel, regionLabel, mapLabel } = geographyLabels(language);
