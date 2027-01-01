import { BLINK_EXPIRED } from '../queue-state.ts';
import type { BotTurnThumbView } from '../../../shared/bot-results.ts';
import { formatToolZodError } from '../../../shared/bot-tools.ts';
import {
  PRE_REPORT_ACTIONS,
  detectiveAnswerSchema,
  eyesLookSchema,
  eyesMoveSchema,
  isAbstain,
} from '../../../shared/detective-tools.ts';
import { flattenReport, sceneReportSchema } from '../../../shared/detective-report.ts';
import { haversineDistanceKm } from '../../../shared/score.ts';
import type { RenderedBotImage } from '../../images/bot-image-service.ts';
import { headingToCardinal, normalizeHeadingDeg } from '../../images/label.ts';
import { bearingDeg } from '../road-walk.ts';
import { moveReplyText } from '../runner-handlers.ts';
import type { AnswerItem, BrokerRequest } from './broker.ts';
import { formatRequestForEyes } from './format.ts';
import { maskPlaceWords } from './guard.ts';
import {
  NEXT_REQUEST_WAIT_MS,
  errorReply,
  roundOver,
  turnsLeft,
  wakeReportWaiters,
  type FrameRecord,
  type SessionState,
  type ToolReply,
} from './state.ts';

/** Eyes tools: camera actions with frame numbers, the scene report and the request loop. */

const ROUND_OVER_TEXT = 'Round over. Make no more calls and exit.';
const OBSERVE_FIRST_TEXT = 'Call observe first to get an image.';
const REPORT_FIRST_TEXT =
  'Submit the scene report first: call report. Your partner cannot start without it.';
/** A frame closer to the start than this counts as taken at the start. */
const AT_START_M = 15;

/** Paid actions the eyes may still spend before the report. */
function preReportLeft(s: SessionState): number {
  return Math.min(PRE_REPORT_ACTIONS, s.opts.moveLimit) - s.turnsUsed;
}

/**
 * The journal step a frame belongs to: the request the eyes received, or the report before the
 * first one. Not the brain's latest ask: that one may have opened after the eyes' request closed.
 */
function eyesTurn(s: SessionState): number {
  return s.eyesRequest?.turn ?? 0;
}

function imageBlocks(imgs: readonly RenderedBotImage[], firstN: number): ToolReply['images'] {
  return imgs.map((img, i) => ({
    name: `frame-${firstN + i}.jpg`,
    base64: img.jpeg.toString('base64'),
    mimeType: 'image/jpeg',
  }));
}

/** Records a delivered frame under the next number and reports it for the journal. */
function addFrame(
  s: SessionState,
  action: FrameRecord['action'],
  view: RenderedBotImage,
  params: NonNullable<BotTurnThumbView['params']>,
  /** The exchange the frame belongs to: the one that was open when the action began. */
  turn: number,
): number {
  const n = s.frames.length + 1;
  const pos = s.opts.tracker.getPosition();
  const metres = haversineDistanceKm(s.opts.target, pos) * 1000;
  const away = metres >= AT_START_M;
  s.frames.push({
    n,
    action,
    heading: params.heading,
    fromStartM: away ? metres : 0,
    fromStartDir: away ? headingToCardinal(bearingDeg(s.opts.target, pos)) : null,
  });
  s.opts.sink.frame({
    turn,
    action,
    n,
    label: view.label,
    thumbUrl: view.thumbUrl,
    fullUrl: view.fullUrl,
    ...(view.replay ? { replay: view.replay } : {}),
    params: { ...params, ...(away ? { fromStartM: Math.round(metres) } : {}) },
  });
  return n;
}

function afterObserveText(s: SessionState): string {
  const left = preReportLeft(s);
  if (left <= 0) return 'Submit the report now: call report.';
  const move = s.opts.moveEnabled ? ' or one move if the area is empty' : '';
  return `Now hunt for text: use look (fov 20–40) to zoom in on likely text${move}. Paid turns before the report: ${left}. Then call report.`;
}

function expiredCamera(s: SessionState): ToolReply {
  // If the first frame arrived too late there can be no report for the brain to wait for.
  if (s.frames.length === 0) wakeReportWaiters(s);
  return errorReply(BLINK_EXPIRED);
}

export async function handleObserve(s: SessionState): Promise<ToolReply> {
  await s.opts.waitStart(s.abort.signal);
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  if (s.opts.blinkExpired?.()) return expiredCamera(s);
  const turn = eyesTurn(s);
  try {
    const views = await s.opts.imageService.getObserveViews({
      target: s.opts.target,
      size: s.opts.imageSize,
    });
    if (roundOver(s)) return { text: ROUND_OVER_TEXT };
    if (s.opts.blinkExpired?.()) return expiredCamera(s);
    const still = s.opts.target.nmpzFrame;
    if (still) {
      const [image] = views;
      if (!image || views.length !== 1) return errorReply('The shared NMPZ frame is unavailable.');
      if (s.frames.length === 0) addFrame(s, 'observe', image, { heading: still.heading }, turn);
      return {
        text: `Frame 1 — shared NMPZ frame. Heading: ${still.heading}°. Submit a report (report) based on this frame alone.`,
        images: imageBlocks([image], 1),
      };
    }
    if (s.frames.length === 0) {
      views.forEach((view, idx) => addFrame(s, 'observe', view, { heading: idx * 90 }, turn));
    }
    const list = views.map((v, i) => `${i + 1} — ${v.label}`).join('; ');
    return { text: `Frames 1–4: ${list}. ${afterObserveText(s)}`, images: imageBlocks(views, 1) };
  } catch (err) {
    if (s.opts.blinkExpired?.()) return expiredCamera(s);
    return errorReply(err instanceof Error ? err.message : String(err));
  }
}

/** Why a paid action cannot run now; null when it may. */
function paidActionProblem(s: SessionState): ToolReply | null {
  if (s.opts.blinkExpired?.()) return expiredCamera(s);
  if (s.frames.length === 0) return errorReply(OBSERVE_FIRST_TEXT);
  if (turnsLeft(s) === 0) {
    return errorReply(
      `Out of paid turns (${s.opts.moveLimit} of ${s.opts.moveLimit}). No turn spent: answer from existing frames or use not_visible.`,
    );
  }
  // The brain cannot start without the report, so the hunt before it is short.
  if (s.report === null && preReportLeft(s) <= 0) {
    return errorReply(
      `At most ${PRE_REPORT_ACTIONS} paid turns before the report. No turn spent: call report, then use the remaining turns for your partner’s requests.`,
    );
  }
  // The brain no longer waits for this request: a frame now would answer nothing and cost a turn
  // the next request may need.
  if (s.eyesRequest && s.broker.current()?.id !== s.eyesRequest.id) {
    return errorReply(
      'The request you were working on is already closed (answered or timed out). No turn spent: call next_request.',
    );
  }
  return null;
}

function chargeTurn(s: SessionState): void {
  s.turnsUsed += 1;
  s.opts.sink.turns(s.turnsUsed);
}

export async function handleLook(s: SessionState, args: unknown): Promise<ToolReply> {
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  const parsed = eyesLookSchema.safeParse(args);
  if (!parsed.success) return errorReply(formatToolZodError(parsed.error));
  const problem = paidActionProblem(s);
  if (problem) return problem;
  const { heading, pitch } = parsed.data;
  const fov = parsed.data.fov ?? 90;
  const pos = s.opts.tracker.getPosition();
  // Read before the camera work: the brain may open the next exchange while the frame renders.
  const turn = eyesTurn(s);
  try {
    const view = await s.opts.imageService.getLookView({
      panoId: pos.panoId,
      lat: pos.lat,
      lng: pos.lng,
      heading,
      pitch,
      fov,
      size: s.opts.imageSize,
      fakeSceneIndex: pos.fakeSceneIndex,
    });
    if (roundOver(s)) return { text: ROUND_OVER_TEXT };
    if (s.opts.blinkExpired?.()) return expiredCamera(s);
    chargeTurn(s);
    const params = {
      heading: normalizeHeadingDeg(heading),
      pitch: Math.round(pitch),
      fov: Math.round(fov),
    };
    const n = addFrame(s, 'look', view, params, turn);
    return { text: `Frame ${n}: ${view.label}`, images: imageBlocks([view], n) };
  } catch (err) {
    return errorReply(err instanceof Error ? err.message : String(err));
  }
}

export async function handleMove(s: SessionState, args: unknown): Promise<ToolReply> {
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  if (!s.opts.moveEnabled) {
    return errorReply('Movement is disabled in this game. No turn spent: use look.');
  }
  const parsed = eyesMoveSchema.safeParse(args);
  if (!parsed.success) return errorReply(formatToolZodError(parsed.error));
  const problem = paidActionProblem(s);
  if (problem) return problem;
  const tracker = s.opts.tracker;
  const prev = tracker.getPosition();
  const distanceM = parsed.data.distance_m;
  const far = distanceM !== undefined;
  const turn = eyesTurn(s);
  try {
    const res = await tracker.stepToward(parsed.data.heading, {
      signal: s.abort.signal,
      ...(far ? { distanceM } : {}),
    });
    if (!res.ok) return errorReply(res.message ?? 'Cannot drive that way. No turn spent.');
    // A short step keeps looking where the eyes asked; a long move looks along the road it took.
    const heading = far ? (res.headingDeg ?? parsed.data.heading) : parsed.data.heading;
    const view =
      roundOver(s) || s.opts.blinkExpired?.()
        ? null
        : await s.opts.imageService.getMoveView({
            panoId: res.position.panoId,
            lat: res.position.lat,
            lng: res.position.lng,
            heading,
            step: res.position.steps,
            size: s.opts.imageSize,
            fakeSceneIndex: res.position.fakeSceneIndex,
          });
    if (s.opts.blinkExpired?.()) {
      tracker.restorePosition(prev);
      return expiredCamera(s);
    }
    if (view === null || roundOver(s)) {
      tracker.restorePosition(prev);
      return { text: ROUND_OVER_TEXT };
    }
    chargeTurn(s);
    s.movesDone += 1;
    const params = {
      heading: normalizeHeadingDeg(heading),
      step: res.position.steps,
      ...(far && res.travelledM !== undefined ? { distanceM: res.travelledM } : {}),
    };
    const n = addFrame(s, 'move', view, params, turn);
    const text = `Frame ${n}. ${moveReplyText(view.label, res, far)} Subsequent look calls use this position.`;
    return { text, images: imageBlocks([view], n) };
  } catch (err) {
    tracker.restorePosition(prev);
    return errorReply(err instanceof Error ? err.message : String(err));
  }
}

export function handleReport(s: SessionState, args: unknown): ToolReply {
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  if (s.frames.length === 0) return errorReply(OBSERVE_FIRST_TEXT);
  if (s.report !== null) return { text: 'Report already accepted. Call next_request.' };
  const parsed = sceneReportSchema.safeParse(args);
  if (!parsed.success) return errorReply(formatToolZodError(parsed.error));
  const lines = flattenReport(parsed.data);
  if (lines.length === 0) {
    return errorReply('Empty report: describe what the frames show in at least one section.');
  }
  // A wrong frame number does not reject the report: rewriting it would cost the brain its time.
  // The eyes never name a place: place words outside «…» are masked before the brain reads them.
  s.report = lines.map((line) => ({ ...line, text: maskPlaceWords(s.guard, line.text).text }));
  s.opts.sink.step(0, { report: s.report });
  wakeReportWaiters(s);
  return { text: 'Report accepted and sent to your partner. Call next_request.' };
}

export async function handleNextRequest(s: SessionState): Promise<ToolReply> {
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  if (s.report === null) return errorReply(REPORT_FIRST_TEXT);
  const request = await s.broker.nextRequest(s.opts.nextRequestWaitMs ?? NEXT_REQUEST_WAIT_MS);
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  if (!request) return { text: 'No requests yet. Call next_request again.' };
  if (!s.movesAtDelivery.has(request.id)) s.movesAtDelivery.set(request.id, s.movesDone);
  // Only one request is open at a time, and it is the brain's latest ask.
  if (s.eyesRequest?.id !== request.id) s.eyesRequest = { id: request.id, turn: s.asks };
  return { text: formatRequestForEyes(s, request) };
}

/** The first frame of the drive made for this request; null while the eyes have not moved. */
function firstDriveFrame(s: SessionState, requestId: string): number | null {
  const movesBefore = s.movesAtDelivery.get(requestId);
  if (movesBefore === undefined) return null;
  return s.frames.filter((f) => f.action === 'move')[movesBefore]?.n ?? null;
}

/** Problems of one answer item against the request and the issued frames; empty when valid. */
function itemProblems(s: SessionState, request: BrokerRequest, item: AnswerItem): string[] {
  const q = request.questions[item.n - 1];
  if (!q) return [`item ${item.n} is not in this request`];
  if (item.value === 'no_road') {
    return q.kind === 'drive' ? [] : [`item ${item.n}: no_road is only for a drive`];
  }
  // Checked before the abstain values: without a move nobody saw the new place, so «not visible»
  // would mislead the brain. Only no_road answers a drive that did not happen.
  const driveFrame = q.kind === 'drive' ? firstDriveFrame(s, request.id) : null;
  if (q.kind === 'drive' && driveFrame === null) {
    return [
      `item ${item.n} is a drive: call move first, then answer from the new frame; if the drive failed, use value "no_road"`,
    ];
  }
  if (isAbstain(item.value)) return [];
  const problems: string[] = [];
  if (item.frame === null) problems.push(`item ${item.n}: provide frame, the frame number`);
  else if (!s.frames.some((f) => f.n === item.frame)) {
    problems.push(`item ${item.n}: frame ${item.frame} does not exist`);
  } else if (driveFrame !== null && item.frame < driveFrame) {
    problems.push(
      `item ${item.n} is a drive: frame ${item.frame} predates the drive; answer from frame ${driveFrame} or later`,
    );
  }
  if (item.confidence === undefined) {
    problems.push(`item ${item.n}: provide confidence, sure or unsure`);
  }
  return problems;
}

/** Every request needs exactly one item: the broker would show a missing one as a timeout. */
function coverageProblems(request: BrokerRequest, items: readonly AnswerItem[]): string[] {
  return request.questions.flatMap((_question, idx) => {
    const n = idx + 1;
    const count = items.filter((item) => item.n === n).length;
    if (count === 1) return [];
    return count === 0
      ? [`item ${n}: missing answer — give one answer per item (or not_visible)`]
      : [`item ${n}: multiple entries in answers — keep just one`];
  });
}

export function handleAnswer(s: SessionState, args: unknown): ToolReply {
  if (roundOver(s)) return { text: ROUND_OVER_TEXT };
  const parsed = detectiveAnswerSchema.safeParse(args);
  if (!parsed.success) return errorReply(formatToolZodError(parsed.error));
  const items: AnswerItem[] = parsed.data.answers.map((a) => ({
    n: a.n,
    value: a.value,
    frame: a.frame ?? null,
    ...(a.confidence && !isAbstain(a.value) ? { confidence: a.confidence } : {}),
  }));
  const current = s.broker.current();
  if (current?.id === parsed.data.request_id) {
    const problems = [
      ...items.flatMap((item) => itemProblems(s, current, item)),
      ...coverageProblems(current, items),
    ];
    if (problems.length > 0) {
      s.opts.sink.correction?.({ role: 'eyes', tool: 'answer', reason: problems.join('; ') });
      return errorReply(
        `Answer rejected:\n- ${problems.join('\n- ')}\nCorrect it and call answer again.`,
      );
    }
  }
  const result = s.broker.answer(parsed.data.request_id, items);
  if (result === 'settled') return { text: 'Answer accepted. Call next_request.' };
  if (result === 'late') {
    return {
      text: 'This request is already closed (timed out); answer discarded. Call next_request.',
    };
  }
  return errorReply('No such request. Call next_request.');
}
