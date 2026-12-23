import { z } from 'zod';
import {
  getBotToolDefinitions,
  observeInputSchema,
  paidToolFields,
} from '../../../shared/bot-tools.ts';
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
  if (!parsed.success) return 'Вызови ровно один инструмент через tool_calls, не текстом.';
  const [call] = parsed.data.tool_calls;
  const name = call.function.name;
  if (!observed && name !== 'observe') return 'Сначала вызови observe({}).';
  if (observed && name === 'observe') return 'Ты уже получил стартовые кадры.';
  if (!tools.some((tool) => tool.function.name === name)) return 'Этот инструмент недоступен.';
  if (name === 'observe' && call.function.arguments === '') call.function.arguments = '{}';
  const args = argumentsObject(call.function.arguments);
  if (!args) return 'Аргументы должны быть объектом JSON.';
  if (name === 'observe' && !observeInputSchema.safeParse(args).success)
    return 'Вызови observe({}).';
  if (
    (name === 'look' || name === 'move') &&
    !paidToolFields.operation_id.safeParse(args.operation_id).success
  ) {
    return 'Укажи operation_id: от 1 до 64 латинских букв, цифр, знаков _ или -.';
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

function result(config: Launch, call: Call, data: z.infer<typeof reply>): Result {
  const name = call.function.name;
  const count = data.images?.length ?? 0;
  const maximum = name === 'observe' && !config.nmpz && !config.vision ? 4 : 1;
  if (!data.isError && name !== 'final_guess' && (!count || count > maximum)) {
    throw new ClientFailure('frame');
  }
  const time = /\nОсталось времени: (\d+) с\.[^\n]*$/.exec(data.text);
  // Some camera failures contain raw transport diagnostics. Pass only known
  // queue instructions, never a URL, file path or exception from the host.
  let text = data.text;
  if (
    data.isError &&
    !/^(?:Вызов (?:look|move|final_guess) отклонён:|Лимит ходов|Движение \(move\)|Время просмотра панорамы)/.test(
      text,
    )
  ) {
    text =
      'Инструмент вернул ошибку. Проверь аргументы по схеме. Для исправления используй новый operation_id или вызови final_guess.' +
      (time?.[0] ?? '');
  }
  return {
    text,
    images: data.isError ? [] : (data.images ?? []).map(jpeg),
    isError: data.isError === true,
    checkpointAllowed: data.checkpointAllowed === true,
    timing: time?.[0] ?? '',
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
