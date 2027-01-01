import { expect, test } from 'bun:test';
import type { ClientViewState, RoundResultEntryView, ServerMessage } from '$shared/protocol';
import { engine } from '../../../shared/i18n/engine';
import { vision } from '../../../shared/i18n/vision';
import { describeError, RequestError } from '../accounts/api';
import { botReason } from './bots';
import { EN } from './en';
import { RUSSIAN } from './russian';
import {
  localizeServerMessage,
  matchStopReason,
  serviceMessage,
  statisticsFailure,
} from './service';

const signIn = 'Sign in to your account first.';
const signInRu = 'Сначала войдите в аккаунт.';
const timeout = 'The AI service did not respond in time.';
const timeoutRu = 'Сервис ИИ не ответил вовремя.';

type Snapshot = Extract<ServerMessage, { type: 'state' }>;

function snapshot(fields: Partial<ClientViewState>): Snapshot {
  const view = {
    startBlockedReasons: [],
    tunnel: {},
    quota: {},
    bots: [],
    availableHarnesses: [],
    players: [],
    replyLanguage: 'ru',
    ...fields,
  } as ClientViewState;
  return { type: 'state', lobbySeq: 42, version: 18, serverNow: 123, view };
}

function russianSnapshot(source: Snapshot): ClientViewState {
  const before = structuredClone(source);
  expect(localizeServerMessage(source, false)).toBe(source);
  const translated = localizeServerMessage(source, true);
  expect(source).toEqual(before);
  if (translated.type !== 'state') throw new Error('Expected a snapshot');
  expect(translated).toEqual({ ...source, view: translated.view });
  return translated.view;
}

test('account messages match in full and statistics failures retain HTTP status', () => {
  expect(serviceMessage(signIn, false)).toBe(signIn);
  expect(serviceMessage(signIn, true)).toBe(signInRu);
  expect(serviceMessage(`Unknown provider: ${signIn}`, true)).toBe(`Unknown provider: ${signIn}`);
  expect(statisticsFailure('request', 401, false)).toBe('Statistics request returned 401');
  expect(statisticsFailure('update', 412, false)).toBe('Statistics update returned 412');
  expect(statisticsFailure('request', 401, true)).toBe('Запрос статистики вернул код 401');
  expect(statisticsFailure('update', 412, true)).toBe('Обновление статистики вернуло код 412');
});

test('a pending account link can redisplay the same server error in either language', () => {
  const failure = new RequestError(401, signIn);
  expect(describeError(failure, 'ru')).toBe(signInRu);
  expect(describeError(failure, 'en')).toBe(signIn);
  expect(failure.message).toBe(signIn);
  const offline = new TypeError('Failed to fetch');
  expect(describeError(offline, 'ru')).toBe('Нет связи с сервером. Попробуйте ещё раз.');
  expect(describeError(offline, 'en')).toBe('Cannot reach the server. Try again.');
});

test('live and archived exhaustion reasons follow the interface language', () => {
  const english = engine.en.exhausted;
  const russian = 'Общие панорамы «Дежавю» закончились. Партия завершена без победителя.';
  for (const reason of [english, russian]) {
    expect(matchStopReason(reason, false)).toBe(english);
    expect(matchStopReason(reason, true)).toBe(russian);
  }
  expect(matchStopReason('Unknown stop reason', true)).toBe('Unknown stop reason');
});

test('authentication errors and replayed acknowledgments keep codes and retry metadata', () => {
  const common = { serverNow: 123, message: signIn };
  const errors = [
    { ...common, type: 'hello_error', code: 'invalid_token' },
    { ...common, type: 'join_error', code: 'nick_taken', seq: 1, lobbySummary: null },
    { ...common, type: 'profile_login_error', code: 'host_required' },
    { ...common, type: 'diagnostics_error' },
    { ...common, type: 'ack', seq: 2, result: 'rate_limited', retryAfterMs: 900 },
  ] satisfies ServerMessage[];
  for (const error of errors) {
    const before = structuredClone(error);
    expect(localizeServerMessage(error, false)).toBe(error);
    expect(localizeServerMessage(error, true)).toEqual({ ...before, message: signInRu });
    expect(error).toEqual(before);
  }
  const challenge: ServerMessage = {
    type: 'diagnostics_required',
    serverNow: 1,
    nick: signIn,
    challenge: signIn,
  };
  expect(localizeServerMessage(challenge, true)).toBe(challenge);
});

test('vision results interpolate the code and preserve the entire provider detail', () => {
  const result: ServerMessage = {
    type: 'vision_check_result',
    serverNow: 1,
    botId: 'bot',
    passed: false,
    elapsedMs: 250,
    message: `The harness could not read code 4291: ${timeout}`,
  };
  expect(localizeServerMessage(result, true)).toEqual({
    ...result,
    message: `Харнесс не считал код 4291: ${timeout}`,
  });
  expect(result.message).toBe(`The harness could not read code 4291: ${timeout}`);
});

test('lobby warnings, quotas and slot errors change independently of names and AI language', () => {
  const source = snapshot({
    replyLanguage: 'en',
    startBlockedReasons: [timeout, 'unknown reason'],
    settingsNotice: timeout,
    quotaWarning: timeout,
    matchWriteError: timeout,
    winsWarning: timeout,
    tunnel: {
      mode: 'local',
      status: 'error',
      inviteUrl: null,
      changedSinceStart: false,
      errorReason: timeout,
    },
    quota: { resetReason: timeout, exceedsMessage: timeout } as ClientViewState['quota'],
    players: [{ name: timeout, mapsError: timeout } as ClientViewState['players'][number]],
    bots: [
      {
        id: 'bot',
        name: timeout,
        model: timeout,
        personalityText: timeout,
        disabledReason: timeout,
        lastVisionCheck: { model: timeout, error: 'Vision confirmed (1234)' },
      } as ClientViewState['bots'][number],
    ],
    availableHarnesses: [
      {
        id: 'api',
        models: [timeout],
        available: false,
        readsOwnerFiles: false,
        reason: timeout,
        versionWarning: timeout,
        fixCommand: timeout,
      },
    ],
  });
  const view = russianSnapshot(source);
  expect(view).toMatchObject({
    replyLanguage: 'en',
    startBlockedReasons: [timeoutRu, 'unknown reason'],
    settingsNotice: timeoutRu,
    quotaWarning: timeoutRu,
    matchWriteError: timeoutRu,
    winsWarning: timeoutRu,
    tunnel: { errorReason: timeoutRu },
    quota: { resetReason: timeoutRu, exceedsMessage: timeoutRu },
    bots: [
      {
        name: timeout,
        model: timeout,
        personalityText: timeout,
        disabledReason: timeoutRu,
        lastVisionCheck: { model: timeout, error: 'Зрение подтверждено (1234)' },
      },
    ],
    availableHarnesses: [
      { models: [timeout], reason: timeoutRu, versionWarning: timeoutRu, fixCommand: timeout },
    ],
  });
  expect(view.players).toBe(source.view.players);
});

test('round updates reuse unchanged branches and entirely unchanged snapshots', () => {
  const source = snapshot({
    active: {
      endsAt: 500,
      allHumansConfirmed: false,
      myConfirmed: false,
      myPin: null,
      confirmedCount: 0,
      playingHumanCount: 1,
      botProgress: [
        {
          name: timeout,
          id: 'bot',
          color: 'p-1',
          wins6h: 0,
          turnsUsed: 1,
          moveLimit: 5,
          status: 'thinking',
        },
      ],
    },
  });
  expect(localizeServerMessage(source, true)).toBe(source);
  const bot = source.view.active?.botProgress[0];
  if (!bot) throw new Error('Expected a bot');
  bot.status = 'aborted';
  bot.abortReason = 'Round timed out';
  const view = russianSnapshot(source);
  expect(view.active?.botProgress[0]).toEqual({ ...bot, abortReason: 'истекло время раунда' });
  expect(view.bots).toBe(source.view.bots);
  expect(view.quota).toBe(source.view.quota);
  const loadingState = {
    waitingFor: [timeout],
    startedLoadingAt: 1,
    countdownStartsAt: null,
    countdownSeconds: null,
    prepError: timeout,
  };
  const loading = snapshot({ loading: loadingState });
  expect(russianSnapshot(loading).loading).toEqual({
    ...loadingState,
    prepError: timeoutRu,
  });
});

test('bot cards and results translate termination only, never authored text or journals', () => {
  const entry: RoundResultEntryView = {
    id: 'bot',
    color: 'p-1',
    wins6h: 0,
    rank: 1,
    lat: null,
    lng: null,
    distanceKm: null,
    roundScore: 0,
    totalScore: 0,
    thumbs: [],
    isAi: true,
    name: timeout,
    quip: timeout,
    explanation: timeout,
    diagnosticsTail: timeout,
    terminationReason: timeout,
    journal: { summary: timeout, finalFinding: 'Париж', steps: [] },
  };
  const expected = { ...entry, terminationReason: timeoutRu };
  const card: ServerMessage = { type: 'final_bot_card', seq: 8, entry };
  expect(localizeServerMessage(card, true)).toEqual({ ...card, entry: expected });
  expect(entry.terminationReason).toBe(timeout);
  const human = { ...entry, isAi: false };
  const source = snapshot({ results: { entries: [entry, human] } as ClientViewState['results'] });
  const entries = russianSnapshot(source).results?.entries;
  expect(entries?.[0]).toEqual(expected);
  expect(entries?.[0]?.journal).toBe(entry.journal);
  expect(entries?.[1]).toBe(human);
});

test('API admission and Detective instructions name the visible vision button', () => {
  expect(EN.lobby.visionBtn).toBe('Check vision');
  expect(vision.en.checkRequired).toContain(`“${EN.lobby.visionBtn}”`);
  expect(EN.playStyle.detectiveHint).toContain(`“${EN.lobby.visionBtn}”`);
  const russian = serviceMessage(vision.en.checkRequired, true);
  expect(russian).toContain(`«${RUSSIAN.lobby.visionBtn}»`);
  expect(RUSSIAN.playStyle.detectiveHint).toContain(`«${RUSSIAN.lobby.visionBtn}»`);
  expect(botReason(russian)).toBe(vision.en.checkRequired);
});

test('English bot status labels agree for live and archived process reasons', () => {
  expect(botReason('launch failed')).toBe('Launch failed');
  expect(botReason('сбой запуска')).toBe('Launch failed');
  expect(botReason('exited without answering')).toBe('Exited without an answer');
  expect(botReason('exited without an answer')).toBe('Exited without an answer');
  expect(botReason('вышел без ответа')).toBe('Exited without an answer');
  expect(botReason('ошибка процесса (код -1)')).toBe('process error (exit code -1)');
  expect(botReason('launch failed: Player')).toBe('launch failed: Player');
});

test('saved CLI vision failures translate only the exact wrapper and keep redacted stderr', () => {
  const saved = 'Харнесс не считал код 4291';
  const english = 'The harness could not read code 4291';
  const detail = 'provider: key=[REDACTED] — Харнесс не считал код 1234';
  expect(botReason(saved)).toBe(english);
  expect(botReason(`${saved}: ${detail}`)).toBe(`${english}: ${detail}`);
  expect(botReason(detail)).toBe(detail);
  expect(botReason(`${saved}0`)).toBe(`${saved}0`);
  expect(botReason(`${saved} failed`)).toBe(`${saved} failed`);
});
