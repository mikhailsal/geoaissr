import { expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { haversineDistanceKm } from '../../shared/score.ts';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { legacyAnswerKey, recoverLegacyAnswers } from './legacy-answers.ts';
import { recoverLegacyJournals } from './legacy-journals.ts';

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

// Value: protects=legacy Detective journals retain the first report from the played generation and only unambiguous replies; fails_when=stale or duplicate calls replace game clues or an ambiguous reply is shown as fact; why_new=existing replay covers one final guess; seam=none.
test('legacy Detective journals retain the first report and leave ambiguous requests pending', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-legacy-journal-'));
  try {
    function call(
      time: string,
      tool: string,
      role: 'brain' | 'eyes',
      gen: number,
      args: Record<string, unknown>,
    ) {
      return {
        ...loggedGuess(guess, '', `2026-11-29T00:00:${time}Z`),
        data: {
          ...loggedGuess(guess, '').data,
          durationMs: 1000,
          tool,
          role,
          gen,
          args,
        },
      };
    }
    const report = (text: string) => ({ sections: { road: [{ text, frame: 1 }] } });
    const ask = { hypothesis: 'Check the sign', requests: [{ kind: 'text', target: 'Sign' }] };
    const reply = {
      request_id: 'request-1',
      answers: [{ n: 1, value: 'unreadable', confidence: 'sure', frame: 1 }],
    };
    const calls = [
      call('01.000', 'report', 'eyes', 1, report('Superseded')),
      call('02.000', 'report', 'eyes', 2, report('First accepted')),
      call('03.000', 'report', 'eyes', 2, report('Ignored duplicate')),
      call('04.800', 'answer', 'eyes', 2, reply),
      call('05.000', 'ask', 'brain', 2, ask),
      call('08.100', 'answer', 'eyes', 2, reply),
      call('08.900', 'answer', 'eyes', 2, reply),
      call('09.000', 'ask', 'brain', 2, ask),
    ];
    writeFileSync(
      path.join(dir, '2026-11-29.jsonl'),
      calls.map((row) => JSON.stringify(row)).join('\n'),
    );
    const archive = path.join(dir, 'journals.json');
    writeFileSync(archive, 'invalid archive');
    let writeErrors = 0;
    const recovered = recoverLegacyJournals(archive, dir, [record], () => {
      writeErrors++;
    });
    const steps = recovered.get(legacyAnswerKey(record, 1, 'bot'))?.journal.steps;
    expect(steps?.[0]?.report).toEqual([{ section: 'road', text: 'First accepted', frame: 1 }]);
    expect(steps?.[1]?.requests?.[0]).toMatchObject({ status: 'abstained', value: 'unreadable' });
    expect(steps?.[2]?.requests?.[0]?.status).toBe('pending');
    expect(writeErrors).toBe(1);
    expect(readFileSync(archive, 'utf8')).toBe('invalid archive');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=an incomplete log scan does not publish answers or journals and retries on restart; fails_when=a cross-day round is frozen from only one day's evidence; why_new=healthy and malformed archive cases do not exercise unreadable log files; seam=none.
test('a log read failure leaves cross-day replay data available for retry', () => {
  if (process.getuid?.() === 0) return;
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-replay-log-retry-'));
  const first = path.join(dir, '2026-11-28.jsonl');
  const second = path.join(dir, '2026-11-29.jsonl');
  const history = { ...record, startedAt: '2026-11-28T23:59:30.000Z' };
  function writeGuess(file: string, time: string, summary: string) {
    const log = loggedGuess(guess, summary, time);
    writeFileSync(file, JSON.stringify({ ...log, data: { ...log.data, durationMs: 1 } }) + '\n');
  }
  try {
    writeGuess(first, '2026-11-28T23:59:58.000Z', 'First guess');
    writeGuess(second, '2026-11-29T00:00:20.000Z', 'Final explanation');
    chmodSync(second, 0o000);
    const answers = path.join(dir, 'answers.json');
    const journals = path.join(dir, 'journals.json');
    let errors = 0;
    const reportError = () => {
      errors++;
    };
    const key = legacyAnswerKey(history, 1, 'bot');
    expect(recoverLegacyAnswers(answers, dir, [history], reportError)[key]).toBeUndefined();
    expect(recoverLegacyJournals(journals, dir, [history], reportError).has(key)).toBe(false);
    expect(errors).toBe(2);
    expect(existsSync(answers)).toBe(false);
    expect(existsSync(journals)).toBe(false);
    chmodSync(second, 0o600);
    expect(recoverLegacyAnswers(answers, dir, [history], reportError)[key]?.explanation).toBe(
      'Final explanation',
    );
    expect(
      recoverLegacyJournals(journals, dir, [history], reportError).get(key)?.journal.summary,
    ).toBe('Final explanation');
    expect(errors).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=startup does not reread old logs for matches saved with their answers; fails_when=a bot without a journal keeps its match a recovery candidate forever; why_new=the other cases have no archived answers; seam=none.
test('a match saved with its answers takes no journal from the logs', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-journal-current-'));
  try {
    const log = loggedGuess(guess, 'Logged');
    writeFileSync(
      path.join(dir, '2026-11-29.jsonl'),
      JSON.stringify({ ...log, data: { ...log.data, durationMs: 1 } }),
    );
    const recovered = (history: MatchRecord, archive: string) =>
      recoverLegacyJournals(path.join(dir, archive), dir, [history], () => {
        throw new Error('Recovery failed');
      }).size;
    const current = {
      ...record,
      rounds: record.rounds.map((round) => ({ ...round, answers: [] })),
    };
    expect(recovered(record, 'older.json')).toBe(1);
    expect(recovered(current, 'current.json')).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
