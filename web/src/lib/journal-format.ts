import { journalCopy as copy } from '../i18n/bots';
import { locale } from '../i18n/locale';
import type { JournalStep, ShiftEffect } from '$shared/bot-journal';
import { formatZoom } from '../i18n/format';

const SHIFT_LABELS: Record<ShiftEffect, string> = {
  excluded: copy.excluded,
  weaker: copy.weaker,
  stronger: copy.stronger,
};

const kmFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const kmIntFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });

export const FIRST_LOOK_TITLE = copy.first;
export const NO_SUMMARY_TEXT = copy.noSummary;
export const NO_FINDING_TEXT = copy.noFinding;
export const ROUND_ENDED_TEXT = copy.noTime;

/** Disclosure caption: “Step by step (3 steps)”. Counts every step, including the first look. */
export function disclosureLabel(count: number): string {
  return copy.disclosure(count);
}

export function shiftLabel(effect: ShiftEffect): string {
  return SHIFT_LABELS[effect];
}

/** Title of a step row, from its action and the camera parameters of its first frame. */
export function stepTitle(step: JournalStep): string {
  if (step.kind === 'observe') return FIRST_LOOK_TITLE;
  // A Detective exchange: the brain's request number k is step k.
  if (step.kind === 'ask') {
    return `${copy.request} ${step.index}${step.control ? ` · ${copy.control}` : ''}`;
  }
  const params = step.frames[0]?.params;
  const heading = params ? ` · ${copy.heading} ${Math.round(params.heading)}°` : '';
  if (step.kind === 'look') {
    const zoomed = params?.fov !== undefined && params.fov > 0 && params.fov < 90;
    const head = zoomed ? `${copy.zoom} ${formatZoom(params.fov ?? 90)}×` : copy.look;
    return `${head}${heading}`;
  }
  const head = params?.step !== undefined ? `${copy.step} ${params.step}` : copy.move;
  // A long move shows how much road it covered.
  const far =
    params?.distanceM !== undefined ? ` · ${Math.round(params.distanceM)} ${copy.metres}` : '';
  return `${head}${heading}${far}`;
}

/** “400 m from start” for a frame the eyes took after driving away; null at the start. */
export function awayFromStart(fromStartM: number | undefined): string | null {
  return fromStartM !== undefined && fromStartM > 0
    ? `${Math.round(fromStartM)} ${copy.fromStart}`
    : null;
}

/**
 * Accessible name of a frame button: “Frame for step N: <action>”. A Detective frame has its own
 * number, the one the report and the answers cite: “Frame 5: <label>”.
 */
export function frameName(
  step: JournalStep,
  frameLabel: string,
  frameNumber?: number,
  fromStartM?: number,
): string {
  if (frameNumber !== undefined) {
    const label = frameLabel.trim();
    const away = awayFromStart(fromStartM);
    const parts = [label, ...(away ? [away] : [])].filter((part) => part.length > 0);
    return parts.length > 0
      ? `${copy.frameTitle} ${frameNumber}: ${parts.join(' · ')}`
      : `${copy.frameTitle} ${frameNumber}`;
  }
  const base = `${copy.stepFrame} ${step.index}: ${stepTitle(step)}`;
  return step.kind === 'observe' && frameLabel.trim() ? `${base} — ${frameLabel.trim()}` : base;
}

export interface FindingLine {
  text: string;
  /** False for a real finding; true for the placeholder texts. */
  placeholder: boolean;
}

/** The “Finding:” content of a step, or null when the step has nothing to say yet. */
export function findingLine(step: JournalStep): FindingLine | null {
  if (step.finding) return { text: step.finding, placeholder: false };
  if (step.findingState === 'missing') return { text: NO_FINDING_TEXT, placeholder: true };
  if (step.findingState === 'round-ended' || step.findingState === 'pending') {
    return { text: ROUND_ENDED_TEXT, placeholder: true };
  }
  return null;
}

export function formatKm(km: number): string {
  return km < 10 ? kmFmt.format(km) : kmIntFmt.format(km);
}

/** The pin line of a step, or null when no point information exists for it. */
export function pinLine(step: JournalStep): string | null {
  if (step.pointMissing) return copy.missingPin;
  if (step.movedKm !== undefined) {
    if (step.movedKm === 0) return copy.samePin;
    if (step.movedKm < 0.1) return copy.slightMove;
    return copy.moved(formatKm(step.movedKm));
  }
  if (step.currentGuess) return copy.firstPin;
  return null;
}
