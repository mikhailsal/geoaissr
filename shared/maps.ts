/**
 * A map is the pool of places a round can start in. The region narrows any map to a continent
 * or to one country; the two settings are independent.
 */
export const ROLLABLE_MAP_IDS = [
  'standard',
  'wild',
  'cities',
  'megacities',
  'capitals',
  'airports',
  'highlands',
  'north',
  'retro',
] as const;
export const MAP_IDS = [...ROLLABLE_MAP_IDS, 'dejavu'] as const;
export type MapId = (typeof MAP_IDS)[number];

export function isMapId(value: string): value is MapId {
  return (MAP_IDS as readonly string[]).includes(value);
}

/** Name of the map in the lobby. */
export const MAP_LABELS_RU: Readonly<Record<MapId, string>> = {
  standard: 'Стандартная',
  wild: 'Глушь',
  cities: 'Города',
  megacities: 'Мегаполисы',
  capitals: 'Столицы',
  airports: 'Аэропорты мира',
  highlands: 'Высокогорье',
  north: 'Север',
  retro: 'Ретро',
  dejavu: 'Дежавю',
};

/**
 * A few words after the map's name in the list of maps, so that “Wilderness” or “North” says what it
 * is before it is picked. The full line under the select follows in `MAP_DESCRIPTIONS_RU`.
 */
export const MAP_OPTION_NOTES_RU: Readonly<Record<MapId, string>> = {
  standard: 'города и случайные точки',
  wild: 'случайные точки, чаще вдали от городов',
  cities: 'от 500 тысяч жителей',
  megacities: 'от 5 миллионов жителей',
  capitals: 'только столицы стран',
  airports: 'до 5 км от аэропорта',
  highlands: 'города выше 2000 м',
  north: 'севернее 60° с. ш.',
  retro: 'панорамы до 2012 года',
  dejavu: 'знакомые панорамы',
};

/** One line under the map select: what kind of places the map holds. */
export const MAP_DESCRIPTIONS_RU: Readonly<Record<MapId, string>> = {
  standard: 'Половина раундов в городах и посёлках, половина в случайных точках страны',
  wild: 'Случайные точки по площади стран: чаще вдали от городов',
  cities: 'Плотная застройка городов от 500 тысяч жителей',
  megacities: 'Только города от 5 миллионов жителей',
  capitals: 'Только столицы стран',
  airports: 'Не дальше 5 км от аэропорта с регулярными рейсами',
  highlands: 'Города от 100 тысяч жителей выше 2000 м над уровнем моря',
  north: 'Только севернее 60° северной широты',
  retro: 'Панорамы, снятые до 2012 года',
  dejavu: 'Панорамы, которые уже видели все игроки за столом. Боты не влияют на выбор',
};

/**
 * What a bot is told about the map in its start prompt: the same fact a player reads in the
 * lobby. Empty for the standard map, so its prompt carries no extra words.
 */
export function getMapPromptNoteRu(map: MapId): string {
  if (map === 'standard') return '';
  const description = MAP_DESCRIPTIONS_RU[map];
  return `; карта «${MAP_LABELS_RU[map]}»: ${description.charAt(0).toLowerCase()}${description.slice(1)}`;
}

export const MAP_LABELS: Readonly<Record<MapId, string>> = {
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

export const MAP_OPTION_NOTES: Readonly<Record<MapId, string>> = {
  standard: 'cities and random locations',
  wild: 'random locations, usually far from cities',
  cities: 'at least 500,000 people',
  megacities: 'at least 5 million people',
  capitals: 'national capitals only',
  airports: 'within 5 km of an airport',
  highlands: 'cities above 2,000 m',
  north: 'north of 60° N',
  retro: 'panoramas from before 2012',
  dejavu: 'familiar panoramas',
};

export const MAP_DESCRIPTIONS: Readonly<Record<MapId, string>> = {
  standard:
    'Half the rounds start in cities and towns, half at random locations across the country',
  wild: 'Random points sampled by country area, usually far from cities',
  cities: 'Built-up areas in cities with at least 500,000 people',
  megacities: 'Only cities with at least 5 million people',
  capitals: 'National capitals only',
  airports: 'Within 5 km of an airport with scheduled flights',
  highlands: 'Cities of at least 100,000 people above 2,000 m elevation',
  north: 'Only north of 60° N',
  retro: 'Panoramas taken before 2012',
  dejavu: 'Panoramas all human players have seen before. Bots do not affect the selection',
};

export function getMapPromptNote(map: MapId): string {
  if (map === 'standard') return '';
  const description = MAP_DESCRIPTIONS[map];
  return `; map “${MAP_LABELS[map]}”: ${description.charAt(0).toLowerCase()}${description.slice(1)}`;
}
