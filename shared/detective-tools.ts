import { z } from 'zod';
import { currentGuessSchema, findingTextSchema, shiftsSchema } from './bot-journal.ts';
import {
  MOVE_DISTANCE_MAX_M,
  MOVE_DISTANCE_MIN_M,
  finalGuessInputSchema,
  observeInputSchema,
  paidToolFields,
  toToolJsonSchema,
} from './bot-tools.ts';
import { sceneReportSchema } from './detective-report.ts';

/**
 * Tool contracts of the Detective play style. A Detective bot is two processes: the brain decides
 * and never sees a frame; the eyes see and never name a place. The server maps each token to one
 * role, and the bridge lists only that role's tools.
 */
export const DETECTIVE_ROLES = ['brain', 'eyes'] as const;
export type DetectiveRole = (typeof DETECTIVE_ROLES)[number];

export const MAX_REQUESTS = 5;
export const TOPIC_MAX_LEN = 120;
export const TEXT_TARGET_MAX_LEN = 80;
export const ANSWER_VALUE_MAX_LEN = 300;
export const CLUE_MAX_LEN = 300;
/** Paid camera actions the eyes may spend before the report: the brain cannot start without it. */
export const PRE_REPORT_ACTIONS = 3;

/** `no_road` answers a drive request only: the move did not happen. */
export const ABSTAIN_VALUES = ['not_visible', 'unreadable', 'no_road'] as const;
export type AbstainValue = (typeof ABSTAIN_VALUES)[number];

export function isAbstain(value: string): value is AbstainValue {
  return (ABSTAIN_VALUES as readonly string[]).includes(value);
}

export const EYES_CONFIDENCE_LEVELS = ['sure', 'unsure'] as const;
export type EyesConfidence = (typeof EYES_CONFIDENCE_LEVELS)[number];

export const GUESS_CONFIDENCE_LEVELS = ['country', 'region', 'guess'] as const;
export type GuessConfidence = (typeof GUESS_CONFIDENCE_LEVELS)[number];

const topicSchema = z
  .string()
  .trim()
  .min(3)
  .max(TOPIC_MAX_LEN)
  .describe(
    'English topic to inspect, e.g. “people in the street: clothing and activities”. No ? or opening auxiliary or question word',
  );

const describeRequest = z.object({ kind: z.literal('describe'), topic: topicSchema }).strict();

const textRequest = z
  .object({
    kind: z.literal('text'),
    target: z
      .string()
      .trim()
      .min(1)
      .max(TEXT_TARGET_MAX_LEN)
      .describe('English description of the text to copy verbatim, e.g. “the largest sign”'),
  })
  .strict();

const driveRequest = z
  .object({
    kind: z.literal('drive'),
    heading: z
      .number()
      .finite()
      .min(0)
      .max(360)
      .describe('Heading along the road (0 north, 90 east)'),
    distance_m: z
      .number()
      .finite()
      .min(MOVE_DISTANCE_MIN_M)
      .max(MOVE_DISTANCE_MAX_M)
      .describe(`Distance to drive in metres (${MOVE_DISTANCE_MIN_M}–${MOVE_DISTANCE_MAX_M})`),
    topic: topicSchema.describe(
      'English topic to describe at the new position, e.g. “road signs and shop signs at the junction”',
    ),
  })
  .strict();

export type DetectiveRequest =
  z.infer<typeof describeRequest> | z.infer<typeof textRequest> | z.infer<typeof driveRequest>;

function askSchema(moveEnabled: boolean) {
  const request = moveEnabled
    ? z.discriminatedUnion('kind', [describeRequest, textRequest, driveRequest])
    : z.discriminatedUnion('kind', [describeRequest, textRequest]);
  return z
    .object({
      hypothesis: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .describe('Your current theories and how to tell them apart'),
      requests: z.array(request).min(1).max(MAX_REQUESTS),
      finding: findingTextSchema
        .optional()
        .describe(
          'What you learned from the report (first ask) or the previous answers, and how it changes your view. Do not repeat earlier findings',
        ),
      shifts: shiftsSchema.optional(),
      current_guess: currentGuessSchema.optional().describe('Your best point now'),
      control: z
        .boolean()
        .optional()
        .describe('true if this request rechecks the clue your theory depends on'),
    })
    .strict();
}

/** The server parses every request kind and refuses a drive itself when movement is off. */
export const detectiveAskSchema = askSchema(true);
export type DetectiveAskInput = z.infer<typeof detectiveAskSchema>;

export const detectiveAnswerSchema = z
  .object({
    request_id: z.string().trim().min(1).max(32),
    answers: z
      .array(
        z
          .object({
            n: z.number().int().min(1).max(MAX_REQUESTS).describe('Request item number'),
            value: z
              .string()
              .trim()
              .min(1)
              .max(ANSWER_VALUE_MAX_LEN)
              .describe(
                'Description in English or verbatim text; not_visible if absent from the frames, unreadable if illegible, no_road if the drive failed',
              ),
            confidence: z
              .enum(EYES_CONFIDENCE_LEVELS)
              .optional()
              .describe('sure if clearly visible; unsure if small, dark or partly hidden'),
            frame: z
              .number()
              .int()
              .min(1)
              .max(99)
              .optional()
              .describe('Number of the frame showing it'),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_REQUESTS),
  })
  .strict();

// The brain sees no frame, so the shared wording (“what the frames showed”) is replaced.
const detectiveFinalSchema = finalGuessInputSchema.extend({
  finding: findingTextSchema.describe(
    'What the latest answers revealed and how it changes your view. Do not repeat earlier findings',
  ),
  confidence: z
    .enum(GUESS_CONFIDENCE_LEVELS)
    .describe(
      'country if confident about the country; region if only confident about the region or continent; guess otherwise',
    ),
  clue: z.string().trim().min(1).max(CLUE_MAX_LEN).describe('The decisive clue'),
});

const finalExtrasSchema = z
  .object({
    confidence: z.enum(GUESS_CONFIDENCE_LEVELS).optional().catch(undefined),
    clue: z.string().trim().min(1).optional().catch(undefined),
  })
  .passthrough();

/** Lenient parse of the Detective's extra `final_guess` fields: a bad value counts as missing. */
export function parseFinalExtras(raw: unknown): {
  confidence: GuessConfidence | null;
  clue: string | null;
} {
  const parsed = finalExtrasSchema.safeParse(raw);
  if (!parsed.success) return { confidence: null, clue: null };
  return {
    confidence: parsed.data.confidence ?? null,
    clue: parsed.data.clue?.slice(0, CLUE_MAX_LEN) ?? null,
  };
}

/** A leading auxiliary or question word can steer the eyes even without a question mark. */
const QUESTION_START =
  /^[^\p{L}\p{N}]*(?:(?:wo|sha|ca)n['’]t|am|is|are|was|were|do|does|did|have|has|had|can|could|may|might|must|shall|should|will|would|who|whom|whose|what|which|when|where|why|how|whether)(?:n['’]t)?(?![\p{L}\p{N}])/iu;

/** Refuse questions, not topics such as “island signs” or “poles: how many”. */
export function hasQuestionForm(text: string): boolean {
  const plain = text.normalize('NFKC').replace(/\p{Cf}/gu, '');
  return plain.includes('?') || QUESTION_START.test(plain);
}

export const eyesLookSchema = z
  .object({
    heading: z.number().finite().min(0).max(360).describe('Camera heading in degrees (0–360)'),
    pitch: z.number().finite().min(-90).max(90).default(0),
    fov: z
      .number()
      .finite()
      .min(10)
      .max(120)
      .optional()
      .describe('Field of view: 90 normal, 20–45 zoomed in'),
  })
  .strict();

export const eyesMoveSchema = z
  .object({
    heading: z.number().finite().min(0).max(360).describe('Heading along the road (0–360)'),
    distance_m: z
      .number()
      .finite()
      .min(MOVE_DISTANCE_MIN_M)
      .max(MOVE_DISTANCE_MAX_M)
      .optional()
      .describe(
        `Long move: distance along the road in metres (${MOVE_DISTANCE_MIN_M}–${MOVE_DISTANCE_MAX_M}). Omit for one short step of about 20 m`,
      ),
  })
  .strict();

const emptyInputSchema = z.object({}).strict();

export interface DetectiveToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

function brainTools(moveEnabled: boolean): DetectiveToolDefinition[] {
  const kinds = moveEnabled
    ? 'describe a topic, copy text verbatim or drive along the road and describe the new scene'
    : 'describe a topic or copy text verbatim';
  return [
    {
      name: 'briefing',
      description:
        'Get the scene report from your partner. Waits until ready (usually 20–30 s from round start). Free. Call this first.',
      inputSchema: toToolJsonSchema(emptyInputSchema),
    },
    {
      name: 'ask',
      description: `Send your partner up to ${MAX_REQUESTS} requests in English: ${kinds}. Give topics, not questions or place names. Waits for an answer (up to ${moveEnabled ? '30 s, or 45 s with a drive' : '30 s'}). Free. Include finding and current_guess every time.`,
      inputSchema: toToolJsonSchema(askSchema(moveEnabled)),
    },
    {
      name: 'final_guess',
      description:
        'Submit lat, lng, confidence, clue, a finding from the latest answers and a first-person summary. Ends the round.',
      inputSchema: toToolJsonSchema(detectiveFinalSchema),
    },
  ];
}

function eyesTools(moveEnabled: boolean, nmpz: boolean): DetectiveToolDefinition[] {
  const move: DetectiveToolDefinition = {
    name: 'move',
    description: `Drive along the road toward heading and get a numbered frame facing the direction of travel. Omit distance_m for a short step of about 20 m or set it for a long move up to ${MOVE_DISTANCE_MAX_M} m. Costs 1 turn. Subsequent look calls use the new position.`,
    inputSchema: toToolJsonSchema(eyesMoveSchema.extend(paidToolFields)),
  };
  return [
    {
      name: 'observe',
      description: nmpz
        ? 'Get the shared NMPZ image (frame 1) and its heading. Free.'
        : 'Get 4 starting frames (frames 1–4: north, east, south, west). Free.',
      inputSchema: toToolJsonSchema(observeInputSchema),
    },
    ...(nmpz
      ? []
      : [
          {
            name: 'look',
            description:
              'Turn or zoom the camera (heading, pitch, fov) and get a new numbered frame. Costs 1 turn.',
            inputSchema: toToolJsonSchema(eyesLookSchema.extend(paidToolFields)),
          },
          ...(moveEnabled ? [move] : []),
        ]),
    {
      name: 'report',
      description:
        'Submit the scene report in English by section, one {text, frame} object per line. Keep copied text verbatim. Once per round, before the first next_request.',
      inputSchema: toToolJsonSchema(sceneReportSchema),
    },
    {
      name: 'next_request',
      description: 'Wait up to 20 s for the next request. Call again if none arrived. Free.',
      inputSchema: toToolJsonSchema(emptyInputSchema),
    },
    {
      name: 'answer',
      description:
        'Answer each item with an English description or verbatim text, confidence and frame number. Free.',
      inputSchema: toToolJsonSchema(detectiveAnswerSchema),
    },
  ];
}

export function getDetectiveToolDefinitions(
  role: DetectiveRole,
  moveEnabled = true,
  nmpz = false,
): DetectiveToolDefinition[] {
  return role === 'brain' ? brainTools(moveEnabled && !nmpz) : eyesTools(moveEnabled, nmpz);
}

export function getDetectiveToolNames(
  role: DetectiveRole,
  moveEnabled = true,
  nmpz = false,
): string[] {
  return getDetectiveToolDefinitions(role, moveEnabled, nmpz).map((tool) => tool.name);
}
