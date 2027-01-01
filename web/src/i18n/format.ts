import { isRu } from './locale';

const pluralRules = new Intl.PluralRules('ru');
const ruNumber = new Intl.NumberFormat('ru-RU');

/** Always Russian: callers supply the three forms of a Russian noun. */
export function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const form = pluralRules.select(Math.abs(Math.trunc(count)));
  return `${ruNumber.format(count)} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

function createFormat(locale: 'en-US' | 'ru-RU') {
  const russian = locale === 'ru-RU';
  const number = russian ? ruNumber : new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  function countEnglish(count: number, noun: string): string {
    return `${number.format(count)} ${noun}${Math.abs(count) === 1 ? '' : 's'}`;
  }

  function formatRounds(count: number): string {
    return russian
      ? pluralizeRu(count, 'раунд', 'раунда', 'раундов')
      : countEnglish(count, 'round');
  }

  function formatPoints(score: number): string {
    const points = Math.round(score);
    return russian ? pluralizeRu(points, 'очко', 'очка', 'очков') : countEnglish(points, 'point');
  }

  function formatTurns(turns: number): string {
    return russian ? pluralizeRu(turns, 'ход', 'хода', 'ходов') : countEnglish(turns, 'turn');
  }

  function formatPercent(value: number): string {
    return percent.format(value);
  }

  /** Reserve 0% and 100% for actual zero and perfect scores. */
  function formatScorePercent(score: number | bigint, maximum: number | bigint): string {
    if (maximum <= 0) return '—';
    const value = (100 * Number(score)) / Number(maximum);
    if (value > 0 && value < 0.05) return `<${formatPercent(0.1)}%`;
    if (value >= 99.95 && score < maximum) return `>${formatPercent(99.9)}%`;
    return formatPercent(value) + '%';
  }

  function formatNumber(n: number | bigint): string {
    return number.format(typeof n === 'bigint' ? n : Math.round(n));
  }

  function formatDistance(distanceKm: number): string {
    if (distanceKm < 1) return `${formatNumber(distanceKm * 1000)} ${russian ? 'м' : 'm'}`;
    return `${formatNumber(distanceKm)} ${russian ? 'км' : 'km'}`;
  }

  function formatSecondsOnly(sec: number): string {
    return `${Math.max(0, Math.round(sec))} ${russian ? 'с' : 's'}`;
  }

  function participantDisplayAria(name: string, isAi: boolean): string {
    return isAi ? `${name}, ${russian ? 'ИИ' : 'AI'}` : name;
  }

  return {
    formatRounds,
    formatPoints,
    formatTurns,
    formatPercent,
    formatScorePercent,
    formatNumber,
    formatDistance,
    formatSecondsOnly,
    participantDisplayAria,
  };
}

export const englishFormat = createFormat('en-US');
export const russianFormat = createFormat('ru-RU');
export const {
  formatRounds,
  formatPoints,
  formatTurns,
  formatPercent,
  formatScorePercent,
  formatNumber,
  formatDistance,
  formatSecondsOnly,
  participantDisplayAria,
} = isRu ? russianFormat : englishFormat;

export function formatTimerClock(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export function formatZoom(fov: number): string {
  return (90 / fov).toFixed(1);
}
