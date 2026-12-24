import { expect, test } from 'bun:test';
import { ghostName, ghostPerformer, mapPatch, mapTitle } from './ghost';
import { lobbyCapacity } from './lobby-number';
import { ghostContext } from './previous-answer';
import { formatStatsMode } from './statistics';

test('the two Déjà Vu options use the same map but explicitly switch the room flag', () => {
  expect(mapPatch('ghost')).toEqual({ map: 'dejavu', ghostMode: true });
  expect(mapPatch('dejavu')).toEqual({ map: 'dejavu', ghostMode: false });
  expect(mapPatch('cities')).toEqual({ map: 'cities' });
  const game = { map: 'dejavu', region: 'world', moveEnabled: false } as const;
  expect(mapTitle(game)).toBe('Дежавю');
  expect(formatStatsMode({ ...game, ghostMode: true })).toBe('Призрачное дежавю · без перемещения');
  expect(formatStatsMode(game)).toBe('Дежавю · без перемещения');
});

test('a same-name recording gets a human figure, its own label and a seat, not a bot slot', () => {
  const seat = ghostPerformer({ id: 'ghost-1', name: 'Нина', isGhost: true, color: 'p-2' });
  expect(seat.appearance.base).toBe('human');
  expect(seat.ai).toBe(false);
  expect(ghostName(seat)).toBe('Призрак · Нина');
  expect(ghostName({ name: seat.name })).toBe('Нина');
  const capacity = lobbyCapacity(10, [{ enabled: true }], 1);
  expect(capacity.playing).toBe(1);
  expect(capacity.seats).toBe('Места в партии: 12 из 12');
  expect(capacity.enableBlocked).not.toBeNull();
  expect(capacity.overfull).toBeNull();
});

test('ghost answers show the drawn camera and only verified confirmation information', () => {
  const hit = { status: 'hit', camera: { mode: 'blink', seconds: 3, movement: 'nmpz' } } as const;
  expect(ghostContext({ ...hit, outcome: 'confirmed', elapsedMs: 24999 })).toBe(
    'Blink · 3 с · NMPZ · ответ на 25-й секунде',
  );
  expect(ghostContext({ ...hit, outcome: 'automatic' })).toBe('Blink · 3 с · NMPZ · Автозачёт');
  expect(ghostContext({ ...hit, outcome: 'confirmed' })).toBe(
    'Blink · 3 с · NMPZ · Время неизвестно',
  );
  expect(ghostContext({ ...hit, elapsedMs: 1000 })).toBe('Blink · 3 с · NMPZ · Время неизвестно');
  expect(ghostContext({ ...hit, status: 'miss', elapsedMs: 25000, outcome: 'confirmed' })).toBe(
    'Не успел',
  );
});
