import type { IncomingMessage, ServerResponse } from 'node:http';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { IDEMPOTENCY_KEY_META } from '@tensorpass/aiconnect/approval-token';
import type { Meter } from './meter.ts';
import { TOOLS } from './tools.ts';

const failure = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });

/** Stateless Streamable HTTP, one server per request, as in the official AI Connect example. */
export async function handleMcp(req: IncomingMessage, res: ServerResponse, body: unknown, meter: Meter): Promise<void> {
  const server = new Server({ name: 'evidencelens', version: '0.1.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const outcome = meter.call(params.name, params.arguments ?? {}, params._meta?.[IDEMPOTENCY_KEY_META]);
    if (outcome.status === 200) return { content: [{ type: 'text' as const, text: JSON.stringify(outcome.result) }] };
    if (outcome.status === 400) return failure(`invalid_request: ${outcome.message}`);
    if (outcome.status === 429) return failure(`rate_limited: retry in ${outcome.retryAfterSeconds} seconds`);
    return failure(outcome.error);
  });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
