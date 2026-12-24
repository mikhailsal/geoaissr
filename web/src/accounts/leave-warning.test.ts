import { expect, test } from 'bun:test';
import { healthAtStake } from './leave-warning';

const guest = { viewerId: 'guest', viewerIsSpectator: false, winCondition: 'damage' } as const;

test('hidden HP during a delayed ghost block warrants a warning only for active players', () => {
  expect(healthAtStake(guest)).toBe(true);
  expect(healthAtStake({ ...guest, viewerIsSpectator: true })).toBe(false);
  expect(healthAtStake({ ...guest, goalReached: true })).toBe(false);
  expect(healthAtStake({ ...guest, winCondition: 'score' })).toBe(false);
});

test('revealed HP warrants a warning only when the guest has health left', () => {
  const ghost = { id: 'ghost', health: 100, damage: 0 };
  const player = { id: guest.viewerId, health: 1, damage: 99 };
  expect(healthAtStake({ ...guest, damage: [ghost, player] })).toBe(true);
  expect(healthAtStake({ ...guest, damage: [ghost, { ...player, health: 0 }] })).toBe(false);
  expect(healthAtStake({ ...guest, damage: [ghost] })).toBe(false);
});
