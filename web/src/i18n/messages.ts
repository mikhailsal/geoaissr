import type { DifficultyPreset, PersonalityPreset } from '$shared/bot-tools';
import type { PlayedCamera } from '$shared/camera';
import { EN } from './en';
import { isRu, text } from './locale';
import { RUSSIAN } from './russian';

export const UI: typeof EN = isRu ? RUSSIAN : EN;

export const PRESET_LABELS: Record<DifficultyPreset, string> = {
  novice: text('Novice', 'Новичок'),
  amateur: text('Amateur', 'Любитель'),
  master: text('Master', 'Мастер'),
  custom: text('Custom', 'Свои настройки'),
};

export const PERSONALITY_LABELS: Record<PersonalityPreset, string> = {
  neutral: text('Neutral', 'Нейтральный'),
  braggart: text('Braggart', 'Хвастун'),
  humble: text('Humble', 'Скромник'),
  scientist: text('Scientist', 'Учёный'),
};

export const EFFORT_LABELS = {
  low: text('Low', 'Низкий'),
  medium: text('Medium', 'Средний'),
  high: text('High', 'Высокий'),
} as const;

/** The shutter and both replays name the same draw, even for incomplete old records. */
export function formatRoundCamera(camera: PlayedCamera): string {
  const labels = {
    moving: UI.lobby.cameraMoving,
    stationary: UI.lobby.cameraStationary,
    nmpz: UI.lobby.cameraNmpz,
  };
  if (camera.mode !== 'blink') return labels[camera.mode];
  const parts = [UI.lobby.cameraBlink];
  if (camera.seconds !== undefined) parts.push(`${camera.seconds} ${text('s', 'с')}`);
  if (camera.movement) {
    const name = labels[camera.movement];
    parts.push(isRu && camera.movement !== 'nmpz' ? name.toLowerCase() : name);
  }
  return parts.join(' · ');
}
