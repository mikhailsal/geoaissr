// Opt in with `bun scripts/measure-bot-load.ts` on a Linux GitHub Actions runner.
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { calculateWorstCaseMatchCost } from '../server/storage/quota.ts';
import type { DetectiveRole } from '../shared/detective-tools.ts';

if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux') {
  throw new Error('This measurement requires Linux GitHub Actions.');
}

// Like test/fake-harness.ts, but keep the transport to sample its PID. Only
// initialize and list tools over stdio. No tool calls, server, keys or network.
function fakeCli(role: DetectiveRole | 'intuit') {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['run', `${import.meta.dir}/../bot-tools/main.ts`],
    env: {
      GEO_API_URL: 'offline:',
      GEO_BOT_TOKEN: 'offline',
      ...(role === 'intuit' ? {} : { GEO_BOT_ROLE: role }),
    },
  });
  const client = new Client({ name: 'fake-harness', version: '1.0.0' }, { capabilities: {} });
  const expected = { intuit: 'final_guess', brain: 'ask', eyes: 'answer' }[role];
  return {
    transport,
    async discover() {
      const options = { timeout: 15_000 };
      await client.connect(transport, options);
      const { tools } = await client.listTools(undefined, options);
      if (!tools.some((tool) => tool.name === expected)) throw new Error(`Missing ${role} tools`);
    },
  };
}

function rssKiB({ transport }: ReturnType<typeof fakeCli>): number {
  const pid = transport.pid;
  if (!pid) throw new Error('Bridge exited before sampling');
  const status = readFileSync(`/proc/${pid}/status`, 'utf8');
  const rss = /^VmRSS:\s+(\d+) kB/m.exec(status)?.[1];
  if (!rss) throw new Error(`Missing RSS for bridge ${pid}`);
  return Number(rss);
}

async function measure(bots: number, style: 'intuit' | 'detective') {
  const clients = Array.from({ length: bots }, () =>
    style === 'detective' ? [fakeCli('brain'), fakeCli('eyes')] : [fakeCli('intuit')],
  ).flat();
  const start = performance.now();
  try {
    const results = await Promise.allSettled(clients.map((client) => client.discover()));
    for (const result of results) {
      if (result.status === 'rejected') {
        throw new Error('Bridge discovery failed', { cause: result.reason });
      }
    }
    const discoveryMs = Math.round(performance.now() - start);
    const samples = clients.map(rssKiB);
    console.log(
      JSON.stringify({
        bots,
        style,
        discoveryMs,
        concurrentBridges: samples.length,
        summedRssKiB: samples.reduce((sum, rss) => sum + rss, 0),
      }),
    );
  } finally {
    await Promise.all(clients.map(({ transport }) => transport.close()));
  }
}

console.log('Street View Static worst-case requests, 5 panorama rounds, 4 moves per bot:');
for (const bots of [3, 6, 11]) {
  const { staticRequests } = calculateWorstCaseMatchCost({
    rounds: 5,
    humanCount: 1,
    botMoveLimits: Array.from({ length: bots }, () => 4),
    tileViewer: true,
  });
  console.log(JSON.stringify({ bots, staticRequests }));
}

console.log(
  `Bun ${Bun.version}: one real MCP bridge per simulated CLI role, startup through tool discovery.`,
);
console.log('Concurrent RSS snapshot, not peak; shared pages counted repeatedly.');
console.log('Excludes parent, AI CLIs, server, image processing and gameplay latency.');
for (const bots of [3, 11]) {
  await measure(bots, 'intuit');
  await measure(bots, 'detective');
}
