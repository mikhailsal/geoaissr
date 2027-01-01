import { REGION_COUNTRIES } from './regions.ts';
import type { LatLng } from './score.ts';

// Natural Earth NAME_RU labels in v1/v2 that differ from the Russian ISO display name.
const legacyLabels: [string, string][] = [
  ['США', 'USA'],
  ['Демократическая Республика Конго', 'COD'],
  ['Республика Гаити', 'HTI'],
  ['Багамские Острова', 'BHS'],
  ['Фолклендские острова', 'FLK'],
  ['ЮАР', 'ZAF'],
  ['Центральноафриканская Республика', 'CAF'],
  ['Республика Конго', 'COG'],
  ['Палестина', 'PSX'],
  ['Объединённые Арабские Эмираты', 'ARE'],
  ['Мьянма', 'MMR'],
  ['Туркмения', 'TKM'],
  ['Белоруссия', 'BLR'],
  ['Молдавия', 'MDA'],
  ['Соломоновы Острова', 'SLB'],
  ['Китайская Народная Республика', 'CHN'],
  ['Турецкая Республика Северного Кипра', 'CYN'],
  ['Сомалиленд', 'SOL'],
  ['Республика Косово', 'KOS'],
];

// ISO 3166-1 codes without a polygon in the v2 dataset. Do not enumerate all AA..ZZ:
// Intl also recognizes obsolete codes, macroregions and private-use aliases.
const territories = (
  'AD AG AI AQ AS AW AX BB BH BL BM BQ BV CC CK CV CW CX DM FM FO GD GF GG GI GP GS GU ' +
  'HK HM IM IO JE KI KM KN KY LC LI MC MF MH MO MP MQ MS MT MU MV NF NR NU PF PM PN PW ' +
  'RE SC SG SH SJ SM ST SX TC TF TK TO TV UM VA VC VG VI WF WS YT'
).split(' ');

const byId = new Map(REGION_COUNTRIES.map(({ id, name }) => [id, name]));
const byIso = new Map(REGION_COUNTRIES.map(({ iso, name }) => [iso, name]));
const english = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });

/** Use the same names for polygon IDs and ISO pins as for newly selected targets. */
export function archivedCountryName(id: string): string | undefined {
  if (!id.startsWith('iso:')) return byId.get(id);
  const iso = id.slice(4);
  if (!/^[A-Z]{2}$/.test(iso)) return undefined;
  return byIso.get(iso) ?? (territories.includes(iso) ? english.of(iso) : undefined);
}

function legacyNames() {
  const russian = new Intl.DisplayNames('ru', { type: 'region', fallback: 'none' });
  const names = new Map<string, string | null>();
  function add(label: string | undefined, name: string | undefined) {
    if (!label || !name) return;
    // An ambiguous label must not silently pick whichever country came last.
    names.set(label, names.has(label) && names.get(label) !== name ? null : name);
  }
  for (const [label, id] of legacyLabels) add(label, byId.get(id));
  for (const name of byId.values()) add(name, name);
  for (const iso of [...byIso.keys(), ...territories]) {
    if (!/^[A-Z]{2}$/.test(iso)) continue;
    const name = archivedCountryName(`iso:${iso}`);
    add(russian.of(iso), name);
    add(english.of(iso), name);
  }
  return names;
}

let names: ReturnType<typeof legacyNames> | undefined;
export type TargetCountry = (target: LatLng) => string | undefined;

export function upgradeCountry(round: unknown, atTarget?: TargetCountry): unknown {
  if (!round || typeof round !== 'object' || !('countryNameRu' in round) || 'countryName' in round)
    return null;
  const fields: Record<string, unknown> = { ...round };
  const { countryNameRu, ...rest } = fields;
  if (typeof countryNameRu !== 'string') return null;
  const { countryId, targetLat: lat, targetLng: lng } = rest;
  const known = typeof countryId === 'string' ? archivedCountryName(countryId) : undefined;
  names ??= legacyNames();
  const label = known ?? names.get(countryNameRu);
  const countryName =
    label ??
    (typeof lat === 'number' &&
    typeof lng === 'number' &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
      ? atTarget?.({ lat, lng })
      : undefined) ??
    countryNameRu;
  return { ...rest, countryName };
}
