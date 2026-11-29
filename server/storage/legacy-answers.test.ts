import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { haversineDistanceKm } from '../../shared/score.ts';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { legacyAnswerKey, recoverLegacyAnswers } from './legacy-answers.ts';

const target = { lat: 0, lng: 0 };
const guess = { lat: 1, lng: 0 };
const record: MatchRecord = {
  version: MATCH_RECORD_VERSION,
  matchId: 'process-id-reused-across-matches',
  startedAt: '2026-11-29T00:00:00.000Z',
  endedAt: '2026-11-29T00:00:30.000Z',
  map: 'standard',
  region: 'world',
  plannedRounds: 1,
  playedRounds: 1,
  moveEnabled: true,
  participants: [],
  humanVsAi: { visible: false, humansTotal: 0, aiTotal: 0 },
  rounds: [
    {
      roundNumber: 1,
      targetLat: target.lat,
      targetLng: target.lng,
      countryNameRu: 'Тест',
      humanWaitMs: null,
      bots: [
        {
          botId: 'bot',
          name: 'Robot',
          harness: 'claude',
          model: 'test',
          hadGuessBeforeStop: true,
          timeToFirstGuessMs: 1000,
          timeToLastGuessMs: 1000,
          turnsUsed: 1,
          score: 100,
          distanceKm: haversineDistanceKm(target, guess),
          terminationReason: 'finished',
        },
      ],
    },
  ],
};

function loggedGuess(args: typeof guess, explanation: string, ts = '2026-11-29T00:00:20.000Z') {
  return {
    event: 'bot_tool_call',
    ts,
    data: {
      matchId: record.matchId,
      slotId: 'bot',
      roundNumber: 1,
      ok: true,
      tool: 'final_guess',
      args: { ...args, summary: explanation },
    },
  };
}

function recover(lines: unknown[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-legacy-answers-'));
  try {
    writeFileSync(
      path.join(dir, '2026-11-29.jsonl'),
      lines.map((row) => JSON.stringify(row)).join('\n'),
    );
    return recoverLegacyAnswers(path.join(dir, 'recovered.json'), dir, [record], () => {
      throw new Error('Recovery failed to persist the answer');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('recovery uses the recorded distance and the match time window for reused room IDs', () => {
  const accepted = loggedGuess(guess, 'Matched');
  const rejected = loggedGuess(guess, 'Rejected', '2026-11-29T00:00:27.000Z');
  rejected.data.ok = false;
  const answers = recover([
    accepted,
    loggedGuess(guess, 'After the match', '2026-11-29T00:00:31.000Z'),
    loggedGuess({ lat: 2, lng: 0 }, 'Wrong distance', '2026-11-29T00:00:26.000Z'),
    rejected,
  ]);
  expect(answers[legacyAnswerKey(record, 1, 'bot')]).toEqual({
    ...guess,
    explanation: 'Matched',
    usedDraft: false,
  });
});

test('equidistant distinct candidates remain unavailable', () => {
  const answers = recover([loggedGuess(guess, 'North'), loggedGuess({ lat: -1, lng: 0 }, 'South')]);
  expect(answers[legacyAnswerKey(record, 1, 'bot')]).toBeUndefined();
});
