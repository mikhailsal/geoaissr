import {
  formatToolZodError,
  normalizeLongitude,
  parseGuessInput,
} from '../../../shared/bot-tools.ts';
import {
  detectiveAskSchema,
  hasQuestionForm,
  parseFinalExtras,
  type DetectiveAskInput,
} from '../../../shared/detective-tools.ts';
import type { ErrorCode } from '../../errors.ts';
import { JOURNAL_FIELD_MISSING_CODE } from '../queue-journal.ts';
import type { AskOutcome, Question } from './broker.ts';
import {
  brainStatusLines,
  formatAskOutcome,
  formatReport,
  journalRequests,
  requestText,
} from './format.ts';
import { maskPlaceWords } from './guard.ts';
import {
  ASK_TIMEOUT_MS,
  BRIEFING_WAIT_MS,
  CONTROL_MIN_LEFT_MS,
  DRIVE_ASK_TIMEOUT_MS,
  MIN_REMAINING_MS,
  errorReply,
  remainingMs,
  roundOver,
  secondsLeft,
  turnsLeft,
  wakeReportWaiters,
  type SessionState,
  type ToolReply,
} from './state.ts';

/**
 * Brain tools: `briefing` returns the eyes' scene report, `ask` sends requests that name a topic,
 * `final_guess` ends the round. The brain never receives an image.
 */

const ROUND_OVER_TEXT = 'Round over: no more calls accepted.';

const minRemaining = (s: SessionState): number => s.opts.minRemainingMs ?? MIN_REMAINING_MS;

function waitForReport(s: SessionState): Promise<void> {
  const waitMs = Math.min(
    s.opts.briefingWaitMs ?? BRIEFING_WAIT_MS,
    remainingMs(s) - minRemaining(s),
  );
  if (waitMs <= 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const blink = s.opts.blinkSignal?.();
    const expire = () => {
      if (s.frames.length === 0) wakeReportWaiters(s);
    };
    const timer = setTimeout(() => {
      wakeReportWaiters(s);
    }, waitMs);
    blink?.addEventListener('abort', expire, { once: true });
    s.reportWaiters.push(() => {
      blink?.removeEventListener('abort', expire);
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * The round deadline moved earlier (every human confirmed). A wait that was sized for the old
 * deadline is cut, so the brain still gets its reply with time left for `final_guess`.
 */
export function onDeadlineMoved(s: SessionState): void {
  s.broker.capWait(remainingMs(s) - minRemaining(s));
  wakeReportWaiters(s);
}

export async function handleBriefing(s: SessionState): Promise<ToolReply> {
  await s.opts.waitStart(s.abort.signal);
  if (roundOver(s)) return errorReply(ROUND_OVER_TEXT);
  const missedView = () => s.frames.length === 0 && s.opts.blinkExpired?.();
  if (s.report === null && !s.eyesDown && !missedView()) await waitForReport(s);
  if (roundOver(s)) return errorReply(ROUND_OVER_TEXT);
  if (s.report === null) {
    if (missedView())
      return errorReply(
        'Viewing time expired before the first frame. Submit your best guess via final_guess.',
      );
    if (s.eyesDown) {
      return errorReply(
        'No report: your partner’s process exited. Call final_guess immediately with your best guess.',
      );
    }
    if (remainingMs(s) <= 2 * minRemaining(s)) {
      return errorReply(
        `Report not ready, ${secondsLeft(s)} s left. Call final_guess immediately with your best guess.`,
      );
    }
    return { text: `Report not ready yet. ${secondsLeft(s)} s left. Call briefing again.` };
  }
  s.briefed = true;
  return {
    text: [
      'Your partner’s scene report (text in «…» is copied verbatim from frames; […] marks a word hidden by the server):',
      formatReport(s, s.report),
      ...brainStatusLines(s),
    ].join('\n'),
  };
}

/** Codes at the start of the brain's corrections; registered in server/errors.ts. */
const QUESTION_FORM_CODE: ErrorCode = 'GEO_DETECTIVE_QUESTION_FORM';
const PLACE_WORD_CODE: ErrorCode = 'GEO_DETECTIVE_PLACE_WORD';
const CONTROL_MISSING_CODE: ErrorCode = 'GEO_DETECTIVE_CONTROL_MISSING';

/** A request that asks a question or names a place is refused and not counted. */
function guardRequests(s: SessionState, requests: readonly Question[]): ToolReply | null {
  for (const q of requests) {
    const text = requestText(q);
    if (hasQuestionForm(text)) {
      return errorReply(
        `[${QUESTION_FORM_CODE}] Request not sent: «${text}» is a question. Give an English topic like “people in the street: clothing and activities”. No ? or opening auxiliary or question word (is, can, which, etc.). Let your partner describe what is visible. Refused requests do not count.`,
      );
    }
    const word = s.guard.findPlaceWord(text);
    if (word !== null) {
      return errorReply(
        `[${PLACE_WORD_CODE}] Request not sent: «${text}» names a place or people («${word}»). Do not suggest a location to your partner. Rephrase in English without place names or demonyms, e.g. “the largest sign”. Script names like “Georgian script” are allowed. Refused requests do not count.`,
      );
    }
  }
  return null;
}

/** A drive costs the eyes a paid action; one ask carries at most one. */
function driveProblem(s: SessionState, requests: readonly Question[]): ToolReply | null {
  const drives = requests.filter((q) => q.kind === 'drive').length;
  if (drives === 0) return null;
  if (!s.opts.moveEnabled) {
    return errorReply('Request not sent: driving is disabled in this game. Remove the drive item.');
  }
  if (drives > 1) {
    return errorReply('Request not sent: only one drive per ask.');
  }
  if (turnsLeft(s) === 0) {
    return errorReply(
      'Request not sent: your partner has no paid turns left to drive. Remove the drive item.',
    );
  }
  return null;
}

/** Every ask owes `finding` and `current_guess`: the brain has read the report by then. */
function journalCorrection(s: SessionState, input: DetectiveAskInput): ToolReply | null {
  const missing = [
    ...(input.finding ? [] : ['finding']),
    ...(input.current_guess ? [] : ['current_guess']),
  ];
  const key = `ask:${s.asks + 1}`;
  if (missing.length === 0 || s.correctionsUsed.has(key)) return null;
  s.correctionsUsed.add(key);
  s.opts.sink.correction?.({
    role: 'brain',
    tool: 'ask',
    reason: missing.join(','),
    missing,
    code: JOURNAL_FIELD_MISSING_CODE,
  });
  const source = s.asks === 0 ? 'the report' : 'the previous answers';
  return errorReply(
    `[${JOURNAL_FIELD_MISSING_CODE}] ask: missing fields: ${missing.join(', ')}. In finding, say what you learned from ${source} and what it changes. Put your best point in current_guess. Request not sent. You get one correction per step: retry with these fields.`,
  );
}

function checkpoint(s: SessionState, point: { lat: number; lng: number }): void {
  s.submittedGuess = true;
  s.opts.sink.guess({ lat: point.lat, lng: point.lng, explanation: '' }, false);
}

/** The finding an ask carries belongs to the step before it, like a camera bot's `finding`. */
function recordStepFinding(s: SessionState, input: DetectiveAskInput): void {
  const point = input.current_guess
    ? { lat: input.current_guess.lat, lng: normalizeLongitude(input.current_guess.lng) }
    : null;
  s.opts.sink.finding({
    turn: s.asks,
    findingState: input.finding ? 'recorded' : 'missing',
    ...(input.finding ? { finding: input.finding } : {}),
    ...(input.shifts?.length ? { shifts: input.shifts } : {}),
    ...(point ? { currentGuess: point } : { pointMissing: true as const }),
  });
  if (point) checkpoint(s, point);
}

/** The outcome as the brain reads it: place words in the eyes' own words are masked. */
function maskOutcome(s: SessionState, outcome: AskOutcome): AskOutcome {
  const items = outcome.items.map((item) => {
    if (item.question.kind === 'text' || item.status !== 'answered' || item.value === null) {
      return item;
    }
    return { ...item, value: maskPlaceWords(s.guard, item.value).text };
  });
  return { ...outcome, items };
}

function askWaitMs(s: SessionState, requests: readonly Question[]): number {
  const drive = requests.some((q) => q.kind === 'drive');
  const timeout = s.opts.askTimeoutMs ?? (drive ? DRIVE_ASK_TIMEOUT_MS : ASK_TIMEOUT_MS);
  return Math.min(timeout, remainingMs(s) - minRemaining(s));
}

export async function handleAsk(s: SessionState, args: unknown): Promise<ToolReply> {
  if (roundOver(s)) return errorReply(ROUND_OVER_TEXT);
  if (!s.briefed) {
    return errorReply(
      'Call briefing first: you need your partner’s report before sending requests.',
    );
  }
  const parsed = detectiveAskSchema.safeParse(args);
  if (!parsed.success) return errorReply(formatToolZodError(parsed.error));
  const requests: Question[] = parsed.data.requests;
  const blocked =
    guardRequests(s, requests) ?? driveProblem(s, requests) ?? journalCorrection(s, parsed.data);
  if (blocked) return blocked;
  const waitMs = askWaitMs(s, requests);
  if (waitMs <= 0) {
    return errorReply(
      'Less than 10 s left: request not sent. Call final_guess immediately with your best point.',
    );
  }
  if (s.broker.hasPending()) {
    return errorReply('The previous request is still open. Wait for the answer.');
  }
  recordStepFinding(s, parsed.data);
  s.asks += 1;
  const turn = s.asks;
  const control = parsed.data.control === true;
  if (control) s.controlAsked = true;
  s.opts.sink.step(turn, {
    reason: parsed.data.hypothesis,
    requests: journalRequests(requests, null),
    ...(control ? { control: true as const } : {}),
  });
  const outcome = maskOutcome(s, await s.broker.ask(requests, waitMs));
  s.opts.sink.step(turn, { requests: journalRequests(requests, outcome.items) });
  const text = formatAskOutcome(s, outcome);
  if (outcome.settledBy === 'eyes_down') {
    return errorReply(
      `${text}\nYour partner is no longer responding. Call final_guess immediately.`,
    );
  }
  return { text };
}

/**
 * The control check. A `final_guess` that comes before any control ask, with time left for one,
 * is refused once with a reminder; its point is kept as a checkpoint. A second `final_guess` is
 * accepted: the brain decides.
 */
function controlReminder(s: SessionState, guess: { lat: number; lng: number }): ToolReply | null {
  if (s.controlAsked || !s.briefed || s.eyesDown || s.opts.blinkExpired?.()) return null;
  if (remainingMs(s) <= CONTROL_MIN_LEFT_MS || s.correctionsUsed.has('final:control')) return null;
  s.correctionsUsed.add('final:control');
  s.opts.sink.correction?.({
    role: 'brain',
    tool: 'final_guess',
    reason: 'control',
    code: CONTROL_MISSING_CODE,
  });
  checkpoint(s, guess);
  return errorReply(
    `[${CONTROL_MISSING_CODE}] Point saved as a checkpoint, not a final guess: no control check yet and ${secondsLeft(s)} s left. Call ask with control: true. Have your partner recheck the decisive clue and include any other topics you still need. Repeating final_guess without a check will submit it.`,
  );
}

/** The fields a final guess owes, as the correction text shows them. */
const FINAL_FIELD_HINTS: Readonly<Record<string, string>> = {
  confidence: 'confidence (country | region | guess)',
};

/** A final guess without its journal fields is refused once; its point is kept as a checkpoint. */
function finalFieldsCorrection(
  s: SessionState,
  guess: NonNullable<ReturnType<typeof parseGuessInput>>,
  extras: ReturnType<typeof parseFinalExtras>,
): ToolReply | null {
  const missing = [
    ...(guess.summary ? [] : ['summary']),
    ...(guess.finding ? [] : ['finding']),
    ...(extras.confidence === null ? ['confidence'] : []),
    ...(extras.clue === null ? ['clue'] : []),
  ];
  if (missing.length === 0 || s.correctionsUsed.has('final')) return null;
  s.correctionsUsed.add('final');
  const shown = missing.map((name) => FINAL_FIELD_HINTS[name] ?? name);
  s.opts.sink.correction?.({
    role: 'brain',
    tool: 'final_guess',
    reason: shown.join(','),
    missing,
    code: JOURNAL_FIELD_MISSING_CODE,
  });
  checkpoint(s, guess);
  return errorReply(
    `[${JOURNAL_FIELD_MISSING_CODE}] final_guess: missing fields: ${shown.join(', ')}. Point saved as a checkpoint. Repeat final_guess with these fields.`,
  );
}

export async function handleFinalGuess(s: SessionState, args: unknown): Promise<ToolReply> {
  // Like the camera bot's final_guess: no guess is recorded before the round has started.
  await s.opts.waitStart(s.abort.signal);
  if (roundOver(s)) return errorReply(ROUND_OVER_TEXT);
  const guess = parseGuessInput(args);
  if (!guess) return errorReply('final_guess: lat and lng must be numbers. Guess not recorded.');
  const reminder = controlReminder(s, guess);
  if (reminder) return reminder;
  const extras = parseFinalExtras(args);
  const fieldsCorrection = finalFieldsCorrection(s, guess, extras);
  if (fieldsCorrection) return fieldsCorrection;
  const { finding, shifts, ...point } = guess;
  s.final = true;
  s.submittedGuess = true;
  s.opts.sink.finding({
    turn: s.asks,
    findingState: finding ? 'recorded' : 'missing',
    ...(finding ? { finding } : {}),
    ...(shifts ? { shifts } : {}),
  });
  s.opts.sink.guess(
    {
      ...point,
      ...(extras.confidence ? { confidence: extras.confidence } : {}),
      ...(extras.clue ? { clue: extras.clue } : {}),
    },
    true,
  );
  s.broker.close();
  s.abort.abort();
  wakeReportWaiters(s);
  return { text: 'Guess accepted. Your round is over.' };
}
