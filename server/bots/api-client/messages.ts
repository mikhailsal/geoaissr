import type { Call, Result, nativeTools } from './relay.ts';
import { ClientFailure, type Launch } from './transport.ts';

const maxTokens = 1024;
export const shortenReply = `Your reply was cut off at ${maxTokens} tokens. Shorten your reasoning and text fields. Retry with one tool call, complete JSON and no extra explanation.`;

interface Exchange {
  call: Call;
  result: Result;
}

function messages({ call, result }: Exchange) {
  const content = result.images.map((url) => ({ type: 'image_url', image_url: { url } }));
  return [
    { role: 'assistant', content: null, tool_calls: [call] },
    { role: 'tool', tool_call_id: call.id, content: result.text },
    ...(content.length ? [{ role: 'user', content }] : []),
  ];
}

export class History {
  private readonly turns: Exchange[] = [];
  correction = '';

  append(call: Call, result: Result) {
    // The next native call already carries the model's finding for the previous
    // frame. Drop just the old pixels; keep that finding and the matched IDs.
    if (result.images.length) {
      for (const turn of this.turns) turn.result.images = [];
    }
    this.turns.push({ call, result });
    // Even a long series of replays must not evict the current frame.
    if (this.turns.length > 6) this.turns.splice(this.turns[0]?.result.images.length ? 1 : 0, 1);
    this.correction = '';
  }

  request(config: Launch, tools: ReturnType<typeof nativeTools>, finalOnly: boolean) {
    const hint = [this.correction, finalOnly ? 'Call final_guess immediately.' : '']
      .filter(Boolean)
      .join(' ');
    const body = JSON.stringify({
      model: config.model,
      messages: [
        { role: 'user', content: config.prompt },
        ...this.turns.flatMap(messages),
        ...(hint ? [{ role: 'user', content: hint }] : []),
      ],
      tools,
      stream: false,
      max_tokens: maxTokens,
    });
    const imageBytes = this.turns.reduce(
      (sum, turn) => sum + turn.result.images.reduce((n, url) => n + url.length, 0),
      0,
    );
    const bytes = Buffer.byteLength(body);
    if (bytes > 6 * 1024 * 1024 || bytes - imageBytes > 128 * 1024)
      throw new ClientFailure('context');
    return body;
  }
}
