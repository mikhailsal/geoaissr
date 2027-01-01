import { expect, test } from 'bun:test';
import type { JournalRequest } from '$shared/bot-journal';
import {
  answerLine,
  confidenceLine,
  reportGroups,
  requestLine,
  roleTokensLine,
} from './detective-format';

function request(partial: Partial<JournalRequest>): JournalRequest {
  return { n: 1, kind: 'describe', text: 'разметка', status: 'answered', ...partial };
}

test('a request reads as what the brain asked for', () => {
  expect(requestLine(request({}))).toBe('разметка');
  expect(requestLine(request({ kind: 'text', text: 'вывеска, кадр 2' }))).toBe(
    'Read: вывеска, кадр 2',
  );
  expect(
    requestLine(request({ kind: 'drive', text: 'указатели', heading: 359.6, distanceM: 400 })),
  ).toBe('Drive 400 m at 360° and describe: указатели');
});

test('an answer shows the eyes words with their confidence and frame', () => {
  expect(answerLine(request({ value: 'белая осевая', confidence: 'unsure', frame: 5 }))).toEqual({
    text: 'белая осевая',
    meta: 'unsure · frame 5',
    answered: true,
  });
  expect(answerLine(request({ value: 'белая осевая', confidence: 'sure' })).meta).toBe('sure');
  expect(answerLine(request({ value: 'белая осевая' })).meta).toBeNull();
});

test('a request without an answer says why, in words', () => {
  const statusText = (partial: Partial<JournalRequest>) => answerLine(request(partial));
  expect(statusText({ status: 'abstained', value: 'not_visible' })).toEqual({
    text: 'not visible',
    meta: null,
    answered: false,
  });
  expect(statusText({ status: 'abstained', value: 'unreadable' }).text).toBe('unreadable');
  expect(statusText({ status: 'abstained', value: 'no_road' }).text).toBe('could not drive there');
  expect(statusText({ status: 'timeout' }).text).toBe('the eyes did not answer');
  expect(statusText({ status: 'eyes_down' }).text).toBe('the eyes disconnected');
  expect(statusText({ status: 'pending' }).text).toBe('round ended before the answer');
});

test('the report is grouped by section in the fixed order, without empty sections', () => {
  const groups = reportGroups([
    { section: 'nature', text: 'Солнце: на юге', frame: 3 },
    { section: 'texts', text: '«TAXI»', frame: 2 },
    { section: 'nature', text: 'пальмы', frame: 4 },
  ]);
  expect(groups.map((g) => [g.title, g.lines.length])).toEqual([
    ['Verbatim text', 1],
    ['Nature', 2],
  ]);
});

test('the final confidence is spelled out', () => {
  expect(confidenceLine('country')).toBe('Confidence: confident about the country');
  expect(confidenceLine('region')).toBe('Confidence: confident about the region');
  expect(confidenceLine('guess')).toBe('Confidence: guess');
  expect(confidenceLine(undefined)).toBeNull();
});

test('the token line splits a Detective by process and names the models only when they differ', () => {
  const usage = (totalTokens: number) => ({
    inputTokens: totalTokens,
    outputTokens: 0,
    cachedInputTokens: 0,
    totalTokens,
  });
  const roleUsage = { brain: usage(3140), eyes: usage(4580) };
  const same = { brain: 'claude-haiku-5-5', eyes: 'claude-haiku-5-5' };
  expect(roleTokensLine({ roleUsage, roleModels: same })).toMatch(/^Brain: 3,140 · Eyes: 4,580$/);
  const split = { brain: 'claude-opus-5-5', eyes: 'gpt-6-luna' };
  expect(roleTokensLine({ roleUsage: { brain: usage(10) }, roleModels: split })).toBe(
    'Brain (claude-opus-5-5): 10 · Eyes (gpt-6-luna): N/A',
  );
  expect(roleTokensLine({})).toBeNull();
});
