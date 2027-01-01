import type { AvatarSlot } from '../../../shared/avatar-catalog';
import { getParticipantColor, type ParticipantColorId } from '../../../shared/colors';
import { text, isRu } from './locale';

export const wardrobe = {
  title: text('Wardrobe', 'Гардероб'),
  profile: text('Profile', 'Профиль'),
  aiSettings: text('AI settings', 'Настройки ИИ'),
  dismiss: text('Close wardrobe', 'Закрыть гардероб'),
  random: text('Random look', 'Случайный образ'),
  restore: text('Restore saved look', 'Вернуть сохранённый образ'),
  sections: text('Wardrobe sections', 'Разделы гардероба'),
  sectionOptions: text('Section options', 'Настройки раздела'),
  base: text('Character base', 'Основа персонажа'),
  human: text('Human', 'Человек'),
  robot: text('Robot', 'Робот'),
  presets: text('Preset looks', 'Готовые образы'),
  cancel: text('Cancel', 'Отмена'),
  done: text('Done', 'Готово'),
  close: text('Close', 'Закрыть'),
  autosave: text('Changes are saved instantly', 'Изменения сохраняются сразу'),
  saving: text('Saving…', 'Сохранение…'),
  save: text('Save look', 'Сохранить образ'),
  color: text('Color', 'Цвет'),
  custom: text('Custom color', 'Свой цвет'),
  linked: text('Match hair color', 'Как у волос'),
  preview: text('Preview: ', 'Предпросмотр: '),
  avatar: text('Avatar ', 'Аватар '),
  rotate: text('Rotate 360°: ', 'Повернуть на 360°: '),
  turnHint: text(
    'Drag to rotate the character. Click for a full turn.',
    'Перетащите, чтобы повернуть персонажа. Нажмите для полного оборота.',
  ),
  instructions: text(
    'Drag or use the arrow keys to rotate. Hold Shift to rotate one degree at a time.',
    'Поверните перетаскиванием или стрелками. С Shift шаг составляет один градус.',
  ),
  wins: text('Wins in the last 6 hours', 'Побед за 6 часов'),
};

const colors: Record<ParticipantColorId, string> = {
  'p-1': 'orange',
  'p-2': 'raspberry',
  'p-3': 'lilac',
  'p-4': 'purple',
  'p-5': 'blue',
  'p-6': 'teal',
  'p-7': 'emerald',
  'p-8': 'lime',
  'p-9': 'brown',
  'p-10': 'gray',
  'p-11': 'pink',
  'p-12': 'sky blue',
};
export function participantColorLabel(id: ParticipantColorId): string {
  return isRu ? getParticipantColor(id).labelRu : colors[id];
}

const looks: Record<string, string> = {
  orbit: 'Orbit',
  rodeo: 'Sunny Rodeo',
  moss: 'Forest Guardian',
  midnight: 'Midnight DJ',
  astral: 'Star Mage',
  relay: 'Sprinter',
  pilot: 'Lunar Pilot',
  neon: 'Neon Racer',
  gallery: 'Gallery Guest',
  candy: 'Candy Comet',
  shore: 'Seaside',
  silk: 'Silk Orbit',
};
export function presetLabel(preset: { id: string; label: string }): string {
  if (isRu) return preset.label;
  const label = looks[preset.id];
  if (!label) throw new Error('Missing wardrobe preset: ' + preset.id);
  return label;
}

export const sections = {
  look: text('Look', 'Образ'),
  clothes: text('Clothes', 'Одежда'),
  hair: text('Hair', 'Причёска'),
  face: text('Face', 'Лицо'),
  facialHair: text('Facial hair', 'Усы и борода'),
  accessories: text('Accessories', 'Аксессуары'),
  body: text('Body', 'Тело'),
};
export const slotNames: Record<AvatarSlot, string> = {
  outfit: text('Tops', 'Верх'),
  bottom: text('Bottoms', 'Низ'),
  shoe: text('Shoes', 'Обувь'),
  hair: text('Haircut', 'Стрижка'),
  dye: text('Hair dye', 'Окрашивание'),
  eyeStyle: text('Eyes', 'Глаза'),
  brow: text('Eyebrows', 'Брови'),
  nose: text('Nose', 'Нос'),
  freckles: text('Freckles', 'Веснушки'),
  mark: text('Markings', 'Рисунок'),
  mustache: text('Mustache', 'Усы'),
  beard: text('Beard', 'Борода'),
  gear: text('Headwear', 'Головной убор'),
  eyewear: text('Glasses', 'Очки'),
  earrings: text('Earrings', 'Серьги'),
  neckwear: text('Neckwear', 'На шею'),
  skin: text('Skin tone', 'Оттенок кожи'),
  faceShape: text('Face shape', 'Форма лица'),
  build: text('Build', 'Телосложение'),
};
