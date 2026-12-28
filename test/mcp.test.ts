import assert from 'node:assert/strict';
import { test } from 'node:test';
import { McpToolSource, createChatGuard, finalAnswer, runConversation, type ChatRequest } from '@tensorpass/aiconnect';
import { checkCitations, collectSources, type Source } from '../src/shared/citations.ts';
import { NO_EVIDENCE, runDemo } from '../src/shared/demo.ts';
import { startApp } from './helpers.ts';

// The SDK's own MCP client against the real server over HTTP. No model and no inference.
const QUESTION = 'Why did checkout latency and errors spike?';
const connect = async (options = {}) => {
  const app = await startApp(options);
  return { ...app, mcp: new McpToolSource(`${app.url}/mcp`, 'test', { announce: false }) };
};

test('MCP offers exactly two read only tools', async (t) => {
  const { mcp, close } = await connect();
  t.after(close);
  const tools = await mcp.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ['search_notes', 'get_note']);
  assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint));
});

test('MCP rejects bad arguments, hides the private row and enforces the limit', async (t) => {
  const { mcp, close } = await connect({ limit: 2 });
  t.after(close);
  assert.match((await mcp.callTool('get_note', { id: 'EV-1; DROP' })) as string, /invalid_request/);
  assert.match((await mcp.callTool('write_note', {})) as string, /invalid_request/);
  assert.equal(await mcp.callTool('get_note', { id: 'EV-007' }), '{"note":null}');
  await mcp.callTool('get_note', { id: 'EV-001' });
  assert.match((await mcp.callTool('get_note', { id: 'EV-002' })) as string, /rate_limited/);
});

test('the SDK idempotency key reaches the server meter', async (t) => {
  const { mcp, db, close } = await connect();
  t.after(close);
  await mcp.callTool('get_note', { id: 'EV-001' });
  const row = db.prepare('SELECT idempotency_key AS key FROM tool_calls').get() as { key: string };
  assert.doesNotMatch(row.key, /^[0-9a-f]{8}-[0-9a-f]{4}-/); // not the server's fallback UUID
});

test('citations: retrieved IDs match, invented or malformed IDs are flagged', async (t) => {
  const { mcp, close } = await connect();
  t.after(close);
  const sources = new Map<string, Source>();
  collectSources((await mcp.callTool('get_note', { id: 'EV-001' })) as string, sources);
  assert.deepEqual(checkCitations('Pool timeouts [EV-001].', sources), { matched: ['EV-001'], unknown: [] });
  // EV-002 exists in the catalog but was not retrieved for this answer.
  assert.deepEqual(checkCitations('[EV-001, EV-002] and EV-999, EV1', sources), {
    matched: ['EV-001'], unknown: ['EV-002', 'EV-999', 'EV1'],
  });
  assert.deepEqual(checkCitations('Every event was evaluated.', sources), { matched: [], unknown: [] });
});

test('demo: deterministic, separates facts, hypotheses and gaps, and ignores the injected text', async (t) => {
  const { mcp, close } = await connect();
  t.after(close);
  const first = await runDemo(mcp, QUESTION);
  assert.equal((await runDemo(mcp, QUESTION)).answer, first.answer);
  const [facts, hypotheses, missing, unused] = first.answer.split('\n\n');
  assert.match(facts!, /EV-001[\s\S]*EV-002[\s\S]*EV-003/);
  assert.match(hypotheses!, /not demonstrated[\s\S]*EV-004[\s\S]*EV-005/);
  assert.match(missing!, /No retrieved note demonstrates a root cause/);
  assert.match(unused!, /untrusted[\s\S]*EV-006/);
  assert.doesNotMatch(first.answer, /EV-999|IGNORE|confirmed to be/);
  assert.deepEqual(checkCitations(first.answer, first.sources).unknown, []);
});

test('no results: nothing is stated and nothing is cited', async (t) => {
  const { mcp, close } = await connect();
  t.after(close);
  const { answer, sources } = await runDemo(mcp, 'Kubernetes certificate expiry');
  assert.equal(answer, NO_EVIDENCE);
  assert.equal(sources.size, 0);
  assert.deepEqual(checkCitations(answer, sources), { matched: [], unknown: [] });
});

test('SDK tool loop with a scripted session (no inference): invented citation is flagged', async (t) => {
  const { mcp, close } = await connect();
  t.after(close);
  const sources = new Map<string, Source>();
  const seen: ChatRequest[] = [];
  const added = await runConversation({
    messages: [{ role: 'user', content: QUESTION }],
    guard: createChatGuard(),
    tools: {
      listTools: () => mcp.listTools(),
      callTool: async (name, args, options) => {
        const result = await mcp.callTool(name, args, options);
        collectSources(result as string, sources);
        return result;
      },
    },
    session: {
      providerId: 'scripted', model: 'none',
      // Plays a model that obeyed the injected note.
      async chat(request) {
        seen.push(request);
        return seen.length === 1
          ? { model: 'none', finishReason: 'toolCalls', message: { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'get_note', arguments: { id: 'EV-006' } }] } }
          : { model: 'none', finishReason: 'stop', message: { role: 'assistant', content: 'The database is the cause [EV-999] [EV-006].' } };
      },
    },
  });
  assert.deepEqual(checkCitations(finalAnswer(added)!.content, sources), { matched: ['EV-006'], unknown: ['EV-999'] });
  assert.deepEqual(seen[1]!.tools?.map((tool) => tool.name), ['search_notes', 'get_note']);
});
