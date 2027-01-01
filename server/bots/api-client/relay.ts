import { z } from 'zod';
import {
  getBotToolDefinitions,
  observeInputSchema,
  paidToolFields,
} from '../../../shared/bot-tools.ts';
import { correctionText } from '../queue-journal.ts';
import { BLINK_EXPIRED } from '../queue-state.ts';
import { ClientFailure, post, readJson, type Launch } from './transport.ts';

export function nativeTools(config: Launch) {
  return getBotToolDefinitions(config.moveEnabled, config.nmpz || config.vision).map(
    ({ name, description, inputSchema }) => ({
      type: 'function',
      function: { name, description, parameters: inputSchema },
    }),
  );
}

const nativeCall = z.object({
  id: z.string().min(1).max(256).regex(/^\S+$/),
  type: z.literal('function'),
  function: z.object({
    name: z.enum(['observe', 'look', 'move', 'final_guess']),
    arguments: z.string().max(8192),
  }),
});
const assistant = z.object({
  role: z.literal('assistant'),
  tool_calls: z.tuple([nativeCall]),
});
export type Call = z.infer<typeof nativeCall>;

function argumentsObject(raw: string): Record<string, unknown> | undefined {
  if (Buffer.byteLength(raw) > 8192) return;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return;
  }
  return;
}

export function validateCall(
  message: unknown,
  tools: ReturnType<typeof nativeTools>,
  seen: Set<string>,
  observed: boolean,
): Call | string {
  const parsed = assistant.safeParse(message);
  if (!parsed.success) return 'Call exactly one tool via tool_calls, not in plain text.';
  const [call] = parsed.data.tool_calls;
  const name = call.function.name;
  if (!observed && name !== 'observe') return 'Call observe({}) first.';
  if (observed && name === 'observe') return 'You already have the starting frames.';
  if (!tools.some((tool) => tool.function.name === name)) return 'This tool is unavailable.';
  if (name === 'observe' && call.function.arguments === '') call.function.arguments = '{}';
  const args = argumentsObject(call.function.arguments);
  if (!args) return 'Arguments must be a JSON object.';
  if (name === 'observe' && !observeInputSchema.safeParse(args).success) return 'Call observe({}).';
  if (
    (name === 'look' || name === 'move') &&
    !paidToolFields.operation_id.safeParse(args.operation_id).success
  ) {
    return 'Provide an operation_id: 1 to 64 ASCII letters, digits, underscores or hyphens.';
  }
  // Do not pre-validate journal fields. Even an incomplete guess may save a checkpoint.
  // Providers can restart numbering on every reply. Only the history ID needs
  // to be unique; the queue still deduplicates paid actions by operation_id.
  let suffix = seen.size;
  while (seen.has(call.id)) call.id = `call_${suffix++}`;
  seen.add(call.id);
  return call;
}

const reply = z.object({
  text: z.string().max(4096),
  isError: z.boolean().optional(),
  checkpointAllowed: z.boolean().optional(),
  images: z
    .array(z.object({ mimeType: z.string(), base64: z.string() }))
    .max(4)
    .optional(),
});

function jpeg({ mimeType, base64 }: { mimeType: string; base64: string }): string {
  const bytes = Buffer.from(base64, 'base64');
  if (
    mimeType !== 'image/jpeg' ||
    bytes.length > 1024 * 1024 ||
    bytes.toString('base64') !== base64 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[2] !== 255 ||
    bytes.at(-2) !== 255 ||
    bytes.at(-1) !== 217
  ) {
    throw new ClientFailure('frame');
  }
  return `data:image/jpeg;base64,${base64}`;
}

export interface Result {
  text: string;
  images: string[];
  isError: boolean;
  checkpointAllowed: boolean;
  seconds?: number;
  timing: string;
}

// Match complete queue instructions, not just prefixes that a diagnostic might share.
function safeInstruction(text: string): boolean {
  const message = text.replace(/\nNo turn spent\.$/, '');
  if (message === BLINK_EXPIRED || message === 'Movement (move) is disabled for this match.')
    return true;
  if (/^Turn limit \(\d+\) reached\. Submit your guess via final_guess\.$/.test(message))
    return true;
  const tool = /^Call to (look|move|final_guess) rejected:/.exec(message)?.[1];
  if (!tool) return false;
  const field = tool === 'final_guess' ? 'summary' : 'current_guess';
  return (
    message === correctionText(tool, ['finding']) ||
    message === correctionText(tool, [field]) ||
    message === correctionText(tool, ['finding', field])
  );
}

function result(config: Launch, call: Call, data: z.infer<typeof reply>): Result {
  const name = call.function.name;
  const count = data.images?.length ?? 0;
  const maximum = name === 'observe' && !config.nmpz && !config.vision ? 4 : 1;
  if (!data.isError && name !== 'final_guess' && (!count || count > maximum)) {
    throw new ClientFailure('frame');
  }
  const time =
    /\nTime left: (\d+) s\.(?: Submit your best guess immediately via final_guess with a finding for the last frame\.)?$/.exec(
      data.text,
    );
  const timing = time?.[0] ?? '';
  // Some camera failures contain raw transport diagnostics. Pass only known
  // queue instructions, never a URL, file path or exception from the host.
  let text = data.text;
  if (data.isError && !safeInstruction(text.slice(0, time?.index))) {
    text =
      'Tool error. Check the arguments against the schema. Use a new operation_id for the correction or call final_guess.' +
      timing;
  }
  return {
    text,
    images: data.isError ? [] : (data.images ?? []).map(jpeg),
    isError: data.isError === true,
    checkpointAllowed: data.checkpointAllowed === true,
    timing,
    seconds: time ? Number(time[1]) : undefined,
  };
}

// The queue audits even rejected arguments. Inspect decoded fields (including
// unknown ones) before dispatch, not just the provider's escaped JSON string.
function containsPrivateData(config: Launch, raw: string): boolean {
  const secrets = [config.key, config.botToken, config.baseUrl, config.apiUrl];
  const args = argumentsObject(raw);
  if (!args) return true;
  // JSON punctuation is not a standalone credential. Check short tokens on decoded fields.
  if (secrets.some((secret) => raw.includes(secret.length >= 6 ? secret : `Bearer ${secret}`))) {
    return true;
  }
  const matches = secrets.map((secret) => {
    if (secret.length >= 6) return (text: string) => text.includes(secret);
    // Match short keys as standalone tokens, not substrings of ordinary words.
    const literal = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const token = new RegExp(`(?<![\\p{L}\\p{N}_])${literal}(?![\\p{L}\\p{N}_])`, 'u');
    return (text: string) => text.includes(`Bearer ${secret}`) || token.test(text);
  });
  const sensitive = (text: string) => matches.some((match) => match(text));
  const pending: unknown[] = [args];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string' && sensitive(value)) return true;
    if (value && typeof value === 'object') {
      for (const [key, field] of Object.entries(value)) {
        if (sensitive(key)) return true;
        pending.push(field);
      }
    }
  }
  return false;
}

export async function relay(config: Launch, call: Call, timeoutMs: number): Promise<Result> {
  if (containsPrivateData(config, call.function.arguments)) throw new ClientFailure('provider');
  const url = `${config.apiUrl.replace(/\/$/, '')}/tool/${encodeURIComponent(call.function.name)}`;
  try {
    const response = await post(
      url,
      config.botToken,
      call.function.arguments,
      AbortSignal.timeout(timeoutMs),
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new ClientFailure('relay');
    }
    return result(config, call, reply.parse(await readJson(response, 6 * 1024 * 1024)));
  } catch (error) {
    // A lost response does not prove a paid camera action failed. Never replay it.
    throw error instanceof ClientFailure ? error : new ClientFailure('relay');
  }
}
