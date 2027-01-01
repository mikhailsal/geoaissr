import { legacyCountryLabel } from '../legacy-countries.ts';
import { MAP_IDS, MAP_LABELS, MAP_LABELS_RU, type MapId } from '../maps.ts';
import { defineMessages } from './catalog.ts';

export const rules = defineMessages({
  choose: ['Choose another map or region.', 'Выберите другую карту или регион.'],
  loosen: [
    'Loosen the filters or reduce the number of rounds.',
    'Ослабьте фильтры или уменьшите число раундов.',
  ],
  play: [
    'Play a regular match with this group, reduce the number of rounds or change the region.',
    'Сыграйте этим составом обычную партию, уменьшите число раундов или смените регион.',
  ],
});

const areas = new Map([
  ['World', 'Весь мир'],
  ['Europe', 'Европа'],
  ['Asia', 'Азия'],
  ['North America', 'Северная Америка'],
  ['South America', 'Южная Америка'],
  ['Africa', 'Африка'],
  ['Oceania', 'Океания'],
]);

export function emptyRegion(map: MapId, region: string): string {
  return `The “${MAP_LABELS[map]}” map has no locations in “${region}”.`;
}

export function noPanorama(map: MapId, region: string, budget: number): string {
  return `Could not find a Google Street View panorama: map “${MAP_LABELS[map]}”, region “${region}”, ${String(budget)} attempts.`;
}

export function shortage(count: number, required: number, filtered: boolean): string {
  const counts = `${String(count)} available, ${String(required)} required`;
  return filtered
    ? `After filtering: ${counts}. ${rules.en.loosen}`
    : `Not enough shared panoramas for Déjà Vu: ${counts}. ${rules.en.play}`;
}

// Re-render the complete message before translating. Only the typed slots can vary.
export function translateRules(message: string): string | undefined {
  const counts =
    /^(?:After filtering|Not enough shared panoramas for Déjà Vu): (\d+) available, (\d+) required\. .+$/.exec(
      message,
    );
  if (counts) {
    const count = Number(counts[1]);
    const required = Number(counts[2]);
    if (!Number.isSafeInteger(count) || !Number.isSafeInteger(required)) return undefined;
    const totals = `доступно ${String(count)}, нужно ${String(required)}.`;
    if (message === shortage(count, required, true))
      return `После фильтрации ${totals} ${rules.ru.get(rules.en.loosen) ?? rules.en.loosen}`;
    if (message === shortage(count, required, false))
      return `Для «Дежавю» не хватает общих панорам: ${totals} ${rules.ru.get(rules.en.play) ?? rules.en.play}`;
    return undefined;
  }
  const slots =
    /^(?:The |Could not find a Google Street View panorama: map )“([^“”\r\n]+)”(?: map has no locations in |, region )“([^“”\r\n]+)”(?:, (\d+) attempts)?\.(?: .+)?$/.exec(
      message,
    );
  if (!slots) return undefined;
  const map = MAP_IDS.find((id) => MAP_LABELS[id] === slots[1]);
  const region = slots[2];
  if (!map || !region) return undefined;
  const label = areas.get(region) ?? legacyCountryLabel(region);
  const empty = emptyRegion(map, region);
  const translated = `На карте «${MAP_LABELS_RU[map]}» нет мест в регионе «${label}»`;
  if (message === empty) return translated;
  if (message === `${empty} ${rules.en.choose}`)
    return `${translated}. ${rules.ru.get(rules.en.choose) ?? rules.en.choose}`;
  const budget = Number(slots[3]);
  if (message === noPanorama(map, region, budget) && Number.isSafeInteger(budget))
    return `Не удалось найти уличную панораму Google: карта «${MAP_LABELS_RU[map]}», регион «${label}», ${String(budget)} попыток`;
  return undefined;
}
