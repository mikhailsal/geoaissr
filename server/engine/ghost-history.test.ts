import { expect, test } from 'bun:test';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord, finishActiveRoundToResults } from './results.ts';
import { createRoomShell } from './shell.ts';
import { trackMatchWrite } from './shell-history.ts';

function history() {
  const active = startActiveBotRound(makeSettings({ rounds: 1 }));
  const finished = finishActiveRoundToResults(active, 100_000, 'timeout').state;
  const record = buildMatchRecord(finished, 101_000);
  const round = record.rounds[0];
  const human = record.participants.find((p) => p.id === 'h');
  if (!round || !human) throw new Error('Expected a completed human round');
  human.profileId = 'host-profile';
  return { finished, record, round, human };
}

// Value: protects=human-only private evidence; fails_when=a ghost carries an unexposed
// attempt even without a profile; seam=archive parser; no_claim=storage I/O.
test('unexposed answers may belong to a human but never a ghost seat', () => {
  const { record, round, human } = history();
  record.ghostMode = true;
  record.participants.push({ ...human, id: 'ghost', isGhost: true, profileId: undefined });
  round.answers?.push({
    id: 'ghost',
    lat: null,
    lng: null,
    distanceKm: null,
    roundScore: 0,
    ghost: { status: 'miss' },
  });
  const attempt = { id: 'h', outcome: 'no_pin' as const, clockShortened: false, atTimeout: true };
  round.privateUnexposed = {
    camera: { mode: 'moving' },
    roundDurationSec: 90,
    attempts: [attempt],
  };
  expect(matchRecordSchema.safeParse(record).success).toBe(true);
  attempt.id = 'ghost';
  expect(matchRecordSchema.safeParse(record).success).toBe(false);
});

function pendingLobby() {
  const { finished, record, round } = history();
  const played = finished.playedRounds[0];
  if (!played) throw new Error('Expected a played round');
  round.privateOpening = {
    panoId: 'fake-secret-pano',
    heading: 0,
    pitch: 0,
    horizontalFov: 90,
    camera: { mode: 'moving' },
    roundDurationSec: 90,
    attempts: [
      {
        id: 'h',
        profileId: 'host-profile',
        exposedAtMs: 10001,
        outcome: 'confirmed',
        elapsedMs: 17000,
        clockShortened: false,
      },
    ],
  };
  played.privateOpening = round.privateOpening;
  round.privateUnexposed = undefined;
  round.fakeSceneIndex = 0;
  round.countryId = 'RUS';
  round.answers = [{ id: 'h', lat: 3, lng: 4, distanceKm: 100, roundScore: 100 }];
  const settings = makeSettings({ map: 'dejavu', rounds: 1, cameraModes: ['moving'] });
  const lobby = reduce(
    makeRoom({ settings, fakeMode: true }),
    {
      type: 'player_join',
      playerId: 'host',
      profileId: 'host-profile',
      name: 'Хост',
      secret: 's',
      color: 'p-1',
      isHost: true,
    },
    200_000,
  ).state;
  const shell = createRoomShell(
    { ...lobby, ghostMode: true },
    {
      matchRecords: [record],
      now: () => 200_000,
      saveSettings: () => undefined,
      confirmQuotaReset: () => Promise.resolve(lobby.quotaSummary),
      prepareRound: () => Promise.resolve(makeTarget()),
      startBotProcesses: () => {},
      releaseBotObserve: () => {},
      stopBotProcess: () => {},
      stopAllBots: () => {},
      clearRoundImages: () => {},
      clearThumbs: () => {},
      appendMatchRecord: () => Promise.resolve(),
      logRoundEnd: () => {},
    },
  );
  return { shell, finished };
}

// Value: protects=eligibility during a peer write; fails_when=a cached option is visible or
// accepted before release; seam=room shell; no_claim=filesystem timing.
test('pending history hides ghost counts and blocks previously issued tokens', () => {
  const { shell, finished } = pendingLobby();
  try {
    const choice = shell.getView('host').ghostChoices?.find((c) => c.self);
    if (!choice) throw new Error('Expected a self ghost');
    const add = { type: 'add_ghost', playerId: 'host', token: choice.token } as const;
    const release = trackMatchWrite({ ...finished, fakeMode: true });
    try {
      expect(shell.getView('host').ghostChoices).toBeUndefined();
      expect(shell.getView('host').dejavuCount).toBeUndefined();
      expect(shell.dispatch(add)).toBe('invalid');
    } finally {
      release();
    }
    expect(shell.getView('host').ghostChoices).toContainEqual(choice);
    expect(shell.dispatch(add)).toBe('ok');
  } finally {
    shell.dispose();
  }
});
