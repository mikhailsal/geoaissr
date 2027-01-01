import { locale } from '../i18n/locale';
import { previousCopy } from '../i18n/round';
import type { GhostAnswer } from '../../../shared/ghost';
import type { Previous } from '../../../shared/dejavu';
import { formatRoundCamera, UI } from '../i18n/messages';

const date = new Intl.DateTimeFormat(locale);
const km = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });

function distance(value: number | null): string {
  if (value === null) return previousCopy.noAnswer;
  return value > 0 && value < 0.001
    ? previousCopy.underMeter
    : `${km.format(value)} ${previousCopy.km}`;
}

function mode(camera: Previous['camera']): string {
  if (!camera) return previousCopy.unknownMode;
  if (camera.mode !== 'blink') return formatRoundCamera(camera);
  const parts: string[] = [UI.lobby.cameraBlink];
  if (camera.seconds !== undefined) parts.push(`${camera.seconds} ${previousCopy.seconds}`);
  if (camera.movement) parts.push(formatRoundCamera({ mode: camera.movement }));
  return parts.join(' · ');
}

export function ghostContext(answer: GhostAnswer): string {
  if (answer.status === 'miss') return previousCopy.missed;
  if (!answer.outcome) return `${mode(answer.camera)} · ${previousCopy.unknownTime}`;
  return context(answer);
}

function context(previous: Previous | GhostAnswer): string {
  const camera = mode(previous.camera);
  if ('pin' in previous && !hasRecordedAnswer(previous)) return camera;
  if (previous.outcome === 'automatic') return `${camera} · ${previousCopy.automatic}`;
  if (previous.elapsedMs === undefined) return `${camera} · ${previousCopy.unknownTime}`;
  const second = Math.max(1, Math.ceil(previous.elapsedMs / 1000));
  return `${camera} · ${previousCopy.answeredAt(second)}`;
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
      hasRecordedAnswer(previous) && before === null
        ? previousCopy.unknownDistance
        : distance(before),
    now: distance(currentKm),
    change: delta === null ? null : sign + distance(Math.abs(delta)),
    context: context(previous),
  };
}
