import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { getBotToolDefinitions, paidToolFields } from '../shared/bot-tools.ts';
import { DETECTIVE_ROLES, getDetectiveToolDefinitions } from '../shared/detective-tools.ts';
import { transportErrorResult } from './transport-error.ts';

interface BackendToolResponse {
  text: string;
  images?: Array<{ name: string; base64: string; mimeType: string }>;
  isError?: boolean;
}

const API_URL = process.env.GEO_API_URL ?? '';
const BOT_TOKEN =
  process.env.GEO_BOT_TOKEN ??
  (process.env.GEO_BOT_TOKEN_FILE
    ? readFileSync(process.env.GEO_BOT_TOKEN_FILE, 'utf8').trim()
    : '');
const DELIVERY_MODE = process.env.GEO_DELIVERY_MODE === 'file' ? 'file' : 'mcp';
const WORK_DIR = process.env.GEO_WORK_DIR ?? process.cwd();
const MOVE_ENABLED = process.env.GEO_MOVE_ENABLED !== 'false';
/** Set for the two processes of a Detective bot; a camera bot has no role. */
const ROLE = DETECTIVE_ROLES.find((role) => role === process.env.GEO_BOT_ROLE);

async function postToolCall(tool: string, args: unknown): Promise<BackendToolResponse> {
  const res = await fetch(`${API_URL}/tool/${encodeURIComponent(tool)}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${BOT_TOKEN}`,
    },
    body: JSON.stringify(args ?? {}),
  });
  return (await res.json()) as BackendToolResponse;
}

function buildContentBlocks(
  result: BackendToolResponse,
): Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> {
  const content: Array<
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  > = [{ type: 'text', text: result.text }];

  if (!result.images || result.images.length === 0) {
    return content;
  }

  if (DELIVERY_MODE === 'file') {
    mkdirSync(WORK_DIR, { recursive: true });
    const savedPaths: string[] = [];
    for (const img of result.images) {
      const safeName = path.basename(img.name).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fullPath = path.join(WORK_DIR, safeName);
      writeFileSync(fullPath, Buffer.from(img.base64, 'base64'));
      savedPaths.push(fullPath);
    }
    content.push({
      type: 'text',
      text: `Снимки сохранены в файлы рабочей директории (прочитайте их через read_file): ${savedPaths.join(', ')}`,
    });
    return content;
  }

  for (const img of result.images) {
    content.push({ type: 'image', data: img.base64, mimeType: img.mimeType });
  }
  return content;
}

async function main(): Promise<void> {
  if (!API_URL || !BOT_TOKEN) {
    throw new Error('GEO_API_URL and GEO_BOT_TOKEN environment variables are required');
  }

  const mcp = new McpServer({ name: 'geo', version: '0.1.0' }, { capabilities: { tools: {} } });

  const nmpz = process.env.GEO_NMPZ === 'true';
  const tools = ROLE
    ? getDetectiveToolDefinitions(ROLE, MOVE_ENABLED, nmpz)
    : getBotToolDefinitions(MOVE_ENABLED, nmpz);

  mcp.server.setRequestHandler(ListToolsRequestSchema, () => Promise.resolve({ tools }));

  mcp.server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const toolName = req.params.name;
    const args = req.params.arguments ?? {};
    // Never mint an ID here: the client could retry under a new JSON-RPC ID or bridge.
    if (
      (toolName === 'look' || toolName === 'move') &&
      !paidToolFields.operation_id.safeParse(args.operation_id).success
    ) {
      const text = 'Укажите operation_id (1–64 знака: A–Z, a–z, 0–9, _, -). Ход не списан.';
      return { content: [{ type: 'text', text }], isError: true };
    }
    try {
      const result = await postToolCall(toolName, args);
      return {
        content: buildContentBlocks(result),
        ...(result.isError ? { isError: true } : {}),
      };
    } catch {
      return transportErrorResult(toolName, ROLE);
    }
  });

  const transport = new StdioServerTransport();
  await mcp.connect(transport);
}

main().catch((err: unknown) => {
  process.stderr.write(`bot-tools failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
