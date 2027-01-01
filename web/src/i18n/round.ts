import { isRu, text } from './locale';

export const roundCopy = {
  heading: text('Heading', 'Направление'),
  worldMap: text('World map', 'Карта мира'),
  zoomIn: text('Zoom in on map', 'Приблизить карту'),
  zoomOut: text('Zoom out on map', 'Отдалить карту'),
  placeGuess: text('Map for placing your guess', 'Карта для отметки догадки'),
  guessMap: text('Guess map', 'Карта догадки'),
  mapShortcut: text('Map (M)', 'Карта (M)'),
  panorama: text('Street panorama', 'Уличная панорама'),
  step: text('Step forward', 'Шаг вперёд'),
  turn: text('Turn', 'Повернуть'),
  points: text('points', 'очки'),
  ghostPush: text('The ghost is rushing you!', 'Призрак торопит вас!'),
  timeUp: text('0 seconds left', 'На таймере 0 секунд'),
  timeLeft: (seconds: 30 | 10 | 5) =>
    isRu ? `Осталось ${seconds} секунд` : `${seconds} seconds left`,
};

export const previousCopy = {
  toggle: text('Previous guesses', 'Прошлые ответы'),
  pin: text('Previous guess', 'Прошлый ответ'),
  noAnswer: text('No guess', 'Без ответа'),
  km: text('km', 'км'),
  underMeter: text('<0.001 km', '<0,001 км'),
  unknownDistance: text('Distance unknown', 'Расстояние неизвестно'),
  unknownMode: text('Mode unknown', 'Режим неизвестен'),
  unknownTime: text('Time unknown', 'Время неизвестно'),
  seconds: text('s', 'с'),
  missed: text('Timed out', 'Не успел'),
  automatic: text('Auto-submitted', 'Автозачёт'),
  answeredAt: (second: number) =>
    isRu ? `ответ на ${second}-й секунде` : `guessed at ${second} s`,
};

// The street sign is part of the scene, not a UI label. Keep the original writing.
export const fakeStreetSign = 'ПРОСПЕКТ · 55°N';
export const fakeCardinals = [
  { deg: 0, label: text('N', 'С') },
  { deg: 90, label: text('E', 'В') },
  { deg: 180, label: text('S', 'Ю') },
  { deg: 270, label: text('W', 'З') },
];
