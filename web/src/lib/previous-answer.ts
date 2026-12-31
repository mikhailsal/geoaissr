import type { GhostAnswer } from '../../../shared/ghost';
import type { Previous } from '../../../shared/dejavu';
import { formatRoundCamera, RU } from '../i18n/ru';

const date = new Intl.DateTimeFormat('ru-RU');
const km = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

function distance(value: number | null): string {
  if (value === null) return 'Без ответа';
  return value > 0 && value < 0.001 ? '<0,001 км' : `${km.format(value)} км`;
}

function mode(camera: Previous['camera']): string {
  if (!camera) return 'Режим неизвестен';
  if (camera.mode !== 'blink') return formatRoundCamera(camera);
  const parts: string[] = [RU.lobby.cameraBlink];
  if (camera.seconds !== undefined) parts.push(`${camera.seconds} с`);
  if (camera.movement) parts.push(formatRoundCamera({ mode: camera.movement }));
  return parts.join(' · ');
}

export function ghostContext(answer: GhostAnswer): string {
  if (answer.status === 'miss') return 'Не успел';
  if (!answer.outcome) return `${mode(answer.camera)} · Время неизвестно`;
  return context(answer);
}

function context(previous: Previous | GhostAnswer): string {
  const camera = mode(previous.camera);
  if ('pin' in previous && !hasRecordedAnswer(previous)) return camera;
  if (previous.outcome === 'automatic') return `${camera} · Автозачёт`;
  if (previous.elapsedMs === undefined) return `${camera} · Время неизвестно`;
  const second = Math.max(1, Math.ceil(previous.elapsedMs / 1000));
  return `${camera} · ответ на ${second}-й секунде`;
}

function hasRecordedAnswer(previous: Previous): boolean {
  return !!previous.pin || previous.outcome === 'confirmed' || previous.outcome === 'automatic';
}

/** Use the frozen distances, not the rounded labels or a new lookup of the location. */
export function previousAnswer(previous: Previous, currentKm: number | null) {
  const before = previous.pin ? previous.distanceKm : null;
  const delta = before === null || currentKm === null ? null : currentKm - before;
  const sign = delta === null || delta === 0 ? '' : delta < 0 ? '−' : '+';
  return {
    date: date.format(previous.seenAtMs),
    then:
      hasRecordedAnswer(previous) && before === null ? 'Расстояние неизвестно' : distance(before),
    now: distance(currentKm),
    change: delta === null ? null : sign + distance(Math.abs(delta)),
    context: context(previous),
  };
}
