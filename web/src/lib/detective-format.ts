import { journalCopy as copy, unknownValue } from '../i18n/bots';
import { language } from '../i18n/locale';
import type { BotJournal, JournalReportLine, JournalRequest } from '$shared/bot-journal';
import type { BotAccounting } from '$shared/bot-results';
import { REPORT_SECTIONS } from '../../../shared/detective-report';
import { formatNumber } from '../i18n/format';
import { UI } from '../i18n/messages';

/** Texts of the Detective play style on the result card: the report and the brain–eyes exchange. */

export const BRAIN_TAG = copy.brain;
export const EYES_TAG = copy.eyes;
export const REPORT_TITLE = copy.report;
/** Said once on the card: the frames in the steps were seen by the eyes, not by the narrator. */
export const BRAIN_BLIND_NOTE = copy.blind;

const CONFIDENCE_LABELS: Record<NonNullable<BotJournal['confidence']>, string> = {
  country: copy.country,
  region: copy.region,
  guess: copy.guess,
};

const ABSTAIN_LABELS: Record<string, string> = {
  not_visible: copy.invisible,
  unreadable: copy.unreadable,
  no_road: copy.noRoad,
};

/** Confidence line: how sure the brain said it was in its final answer. */
export function confidenceLine(confidence: BotJournal['confidence']): string | null {
  return confidence ? `${copy.confidence}: ${CONFIDENCE_LABELS[confidence]}` : null;
}

/** What the brain asked for, as one line. */
export function requestLine(request: JournalRequest): string {
  if (request.kind === 'text') return `${copy.read}: ${request.text}`;
  if (request.kind === 'drive') {
    const metres = Math.round(request.distanceM ?? 0);
    const heading = Math.round(request.heading ?? 0);
    return `${copy.drive(metres, heading)}: ${request.text}`;
  }
  return request.text;
}

export interface AnswerLine {
  text: string;
  /** “sure · frame 5”; null when the eyes gave no answer. */
  meta: string | null;
  /** False when the line is a status, not the eyes' words. */
  answered: boolean;
}

function answerMeta(request: JournalRequest): string | null {
  const parts = [
    ...(request.confidence ? [request.confidence === 'sure' ? copy.sure : copy.unsure] : []),
    ...(request.frame !== undefined ? [`${copy.frame} ${request.frame}`] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** What the eyes answered, or why there is no answer. */
export function answerLine(request: JournalRequest): AnswerLine {
  const status = (text: string): AnswerLine => ({ text, meta: null, answered: false });
  if (request.status === 'answered') {
    return { text: request.value ?? '', meta: answerMeta(request), answered: true };
  }
  if (request.status === 'abstained') {
    return status(ABSTAIN_LABELS[request.value ?? ''] ?? copy.noAnswer);
  }
  if (request.status === 'timeout') return status(copy.timeout);
  if (request.status === 'eyes_down') return status(copy.offline);
  return status(copy.ended);
}

export interface ReportGroup {
  id: string;
  title: string;
  lines: JournalReportLine[];
}

/** The report grouped by section, in the fixed section order; empty sections are left out. */
export function reportGroups(lines: readonly JournalReportLine[]): ReportGroup[] {
  return REPORT_SECTIONS.map(({ id, ...labels }) => ({
    id,
    title: labels[language],
    lines: lines.filter((line) => line.section === id),
  })).filter((group) => group.lines.length > 0);
}

/**
 * “Brain: 3,140 · Eyes: 4,580”: the tokens of each process of a Detective. The models are named
 * only when the two processes ran on different ones. Null for a bot that played Intuit.
 */
export function roleTokensLine(
  accounting: Pick<BotAccounting, 'roleUsage' | 'roleModels'>,
): string | null {
  const { roleUsage, roleModels } = accounting;
  if (!roleUsage) return null;
  const named = roleModels && roleModels.brain !== roleModels.eyes ? roleModels : undefined;
  const part = (role: 'brain' | 'eyes', label: string): string => {
    const usage = roleUsage[role];
    const model = named ? ` (${named[role]})` : '';
    return `${label}${model}: ${usage ? formatNumber(usage.totalTokens) : unknownValue}`;
  };
  return `${part('brain', UI.playStyle.brain)} · ${part('eyes', UI.playStyle.eyes)}`;
}
