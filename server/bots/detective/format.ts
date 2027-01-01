import { BLINK_EXPIRED } from '../queue-state.ts';
import type { JournalReportLine, JournalRequest } from '../../../shared/bot-journal.ts';
import { REPORT_SECTIONS } from '../../../shared/detective-report.ts';
import {
  ANSWER_VALUE_MAX_LEN,
  isAbstain,
  type AbstainValue,
} from '../../../shared/detective-tools.ts';
import type { AskOutcome, BrokerRequest, Question, SettledItem } from './broker.ts';
import { frameNote, secondsLeft, turnsLeft, type SessionState } from './state.ts';

/** English texts the two roles read. Kept apart from the session logic so both stay small. */

const ABSTAIN_TEXT: Record<AbstainValue, string> = {
  not_visible: 'not visible',
  unreadable: 'unreadable',
  no_road: 'could not drive',
};

/** The words of a request the eyes will read. */
export function requestText(q: Question): string {
  return q.kind === 'text' ? q.target : q.topic;
}

function requestTitle(q: Question): string {
  if (q.kind === 'text') return `Text «${q.target}»`;
  if (q.kind === 'drive') {
    return `Drive ${Math.round(q.distance_m)} m at ${Math.round(q.heading)}°, «${q.topic}»`;
  }
  return `«${q.topic}»`;
}

/** « (unsure, frame 5)»: the confidence mark and the frame of an answer. */
function answerTail(s: SessionState, item: SettledItem): string {
  const parts = [
    ...(item.confidence ? [item.confidence] : []),
    ...(item.frame === null ? [] : [frameNote(s, item.frame)]),
  ];
  return parts.length === 0 ? '' : ` (${parts.join(', ')})`;
}

function itemLine(s: SessionState, item: SettledItem): string {
  const title = `${item.n}. ${requestTitle(item.question)}`;
  if (item.status === 'timeout') return `${title}: your partner did not answer in time`;
  if (item.status === 'eyes_down') return `${title}: no answer, your partner’s process exited`;
  const value = item.value ?? '';
  if (item.status === 'abstained') {
    return `${title}: ${isAbstain(value) ? ABSTAIN_TEXT[value] : value}`;
  }
  const shown = item.question.kind === 'text' ? `"${value}"` : value;
  return `${title}: ${shown}${answerTail(s, item)}`;
}

/** The lines every reply to the brain ends with: the clock and the eyes' paid actions. */
export function brainStatusLines(s: SessionState): string[] {
  const left = secondsLeft(s);
  return [
    s.opts.blinkExpired?.()
      ? `Time left: ${left} s. ${BLINK_EXPIRED}`
      : s.opts.target.nmpzFrame
        ? `Time left: ${left} s. Your partner has only frame 1.`
        : `Time left: ${left} s. Partner’s paid turns left: ${turnsLeft(s)}.`,
    ...(left <= 15 ? ['Call final_guess immediately with a finding from the latest answers.'] : []),
  ];
}

export function formatAskOutcome(s: SessionState, outcome: AskOutcome): string {
  return [
    `Answers to request ${outcome.requestId}:`,
    ...outcome.items.map((item) => itemLine(s, item)),
    ...brainStatusLines(s),
  ].join('\n');
}

/** The report as the brain reads it: every section named, every line with its frame. */
export function formatReport(s: SessionState, lines: readonly JournalReportLine[]): string {
  const out: string[] = [];
  for (const { id, en } of REPORT_SECTIONS) {
    out.push(`${en}:`);
    const section = lines.filter((line) => line.section === id);
    if (section.length === 0) out.push('- nothing noted');
    for (const line of section) out.push(`- ${line.text} (${frameNote(s, line.frame)})`);
  }
  return out.join('\n');
}

function requestForEyes(q: Question, n: number): string {
  if (q.kind === 'text') {
    return `${n}. Copy this text verbatim: «${q.target}». Set value to the exact text (any script) or not_visible / unreadable.`;
  }
  if (q.kind === 'drive') {
    const call = `move(heading=${Math.round(q.heading)}, distance_m=${Math.round(q.distance_m)})`;
    return `${n}. Drive along the road: ${call}, then describe in English from the new frames: «${q.topic}». If there is no road that way, try a nearby heading along the road. If you cannot drive at all, use value "no_road".`;
  }
  return `${n}. Describe in your own words what you see: «${q.topic}». Set value to a short English description (up to ${ANSWER_VALUE_MAX_LEN} characters), not_visible if absent, or unreadable.`;
}

function framesLine(s: SessionState): string {
  if (s.frames.length === 0) return 'No frames yet: call observe first.';
  const parts = s.frames.map((f) => `${f.n} (${f.action} ${Math.round(f.heading)}°)`);
  return `Available frames: ${parts.join(', ')}.`;
}

export function formatRequestForEyes(s: SessionState, request: BrokerRequest): string {
  const actions = s.opts.moveEnabled ? 'look and move' : 'look';
  // The real time left: near the end of a round the brain waits less than the usual limit.
  const seconds = Math.max(1, Math.round(request.leftMs / 1000));
  return [
    `Request ${request.id}. Reply via answer(request_id="${request.id}", answers=[{n, value, confidence, frame}]).`,
    ...request.questions.map((q, idx) => requestForEyes(q, idx + 1)),
    framesLine(s),
    s.opts.blinkExpired?.()
      ? `${BLINK_EXPIRED} Up to ${seconds} s for this request.`
      : s.opts.target.nmpzFrame
        ? `Answer only from frame 1. Do not invent unseen details. Up to ${seconds} s for this request.`
        : `Paid turns left (${actions}): ${turnsLeft(s)}. Zoom in on small details before answering; up to ${seconds} s for this request.`,
  ].join('\n');
}

/** The requests of an exchange as the journal stores them; `items` is null while the eyes work. */
export function journalRequests(
  questions: readonly Question[],
  items: readonly SettledItem[] | null,
): JournalRequest[] {
  return questions.map((q, idx) => {
    const item = items?.[idx];
    return {
      n: idx + 1,
      kind: q.kind,
      text: requestText(q),
      ...(q.kind === 'drive' ? { heading: q.heading, distanceM: q.distance_m } : {}),
      status: item?.status ?? 'pending',
      ...(item?.value ? { value: item.value } : {}),
      ...(item?.confidence ? { confidence: item.confidence } : {}),
      ...(item && item.frame !== null ? { frame: item.frame } : {}),
    };
  });
}
