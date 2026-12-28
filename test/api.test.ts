import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { startApp } from './helpers.ts';

const search = { tool: 'search_notes', arguments: { query: 'checkout latency' } };

function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${url}/api/meter/tool-calls`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': 'key-00000001', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const usage = async (url: string) => ((await (await fetch(`${url}/api/meter`)).json()) as { used: number }).used;

test('200: a call is counted once, and a replay with the same key is not counted again', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const first = (await (await post(app.url, search)).json()) as any;
  assert.equal(first.replayed, false);
  assert.ok(first.result.results.length);
  const second = await post(app.url, search);
  assert.equal(second.status, 200);
  assert.equal(((await second.json()) as any).replayed, true);
  assert.equal(await usage(app.url), 1);
  const reused = await post(app.url, { tool: 'get_note', arguments: { id: 'EV-001' } });
  assert.equal(reused.status, 409);
});

test('400: invalid input is refused and consumes no quota', async (t) => {
  const app = await startApp();
  t.after(app.close);
  const bad = [
    '{', { tool: 'delete_note', arguments: {} }, { tool: 'search_notes', arguments: { query: 'x'.repeat(121) } },
    { tool: 'search_notes', arguments: { query: 'latency', limit: 1000 } },
    { tool: 'search_notes', arguments: { query: 'latency', sql: 'x' } }, { tool: 'get_note', arguments: { id: '../etc' } },
  ];
  for (const body of bad) assert.equal((await post(app.url, body)).status, 400, JSON.stringify(body));
  assert.equal((await post(app.url, search, { 'idempotency-key': 'x' })).status, 400);
  assert.equal((await post(app.url, 'x'.repeat(9000))).status, 413);
  assert.equal(await usage(app.url), 0);
});

test('429: the limit applies, with Retry-After, and the window frees it', async (t) => {
  let now = 1_000_000;
  const app = await startApp({ limit: 2, windowMs: 60_000, now: () => now });
  t.after(app.close);
  for (const key of ['key-aaaaaaaa', 'key-bbbbbbbb']) {
    assert.equal((await post(app.url, search, { 'idempotency-key': key })).status, 200);
  }
  const over = await post(app.url, search, { 'idempotency-key': 'key-cccccccc' });
  assert.equal(over.status, 429);
  assert.equal(over.headers.get('retry-after'), '60');
  // A replay of a counted call still answers at the limit.
  assert.equal((await post(app.url, search, { 'idempotency-key': 'key-aaaaaaaa' })).status, 200);
  now += 60_001;
  assert.equal((await post(app.url, search, { 'idempotency-key': 'key-cccccccc' })).status, 200);
});

test('503: a failed tool is not counted, leaks nothing, and the same key can retry', async (t) => {
  let broken = true;
  const app = await startApp({
    execute: () => {
      if (broken) throw new Error('secret internal detail');
      return { results: [] };
    },
  });
  t.after(app.close);
  const failed = await post(app.url, search);
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /secret/);
  assert.equal(await usage(app.url), 0);
  broken = false;
  assert.equal((await post(app.url, search)).status, 200);
});

test('the meter stores no query text', async (t) => {
  const app = await startApp();
  t.after(app.close);
  await post(app.url, { tool: 'search_notes', arguments: { query: 'zebraprompt do not store me' } });
  const rows = app.db.prepare('SELECT * FROM tool_calls').all();
  assert.equal(rows.length, 1);
  assert.doesNotMatch(JSON.stringify(rows), /zebraprompt/);
});

test('private rows are never served', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.equal((await fetch(`${app.url}/api/notes/EV-007`)).status, 404);
  assert.equal((await fetch(`${app.url}/api/notes/EV-001`)).status, 200);
  const found = await (await post(app.url, { tool: 'search_notes', arguments: { query: 'private checkout customer export', limit: 6 } })).text();
  assert.doesNotMatch(found, /EV-007|PRIVATE-MARKER/);
});

test('only the local origin is allowed, and no CORS header is sent', async (t) => {
  const app = await startApp();
  t.after(app.close);
  assert.equal((await fetch(`${app.url}/api/meter`, { headers: { origin: 'https://evil.example' } })).status, 403);
  const own = await fetch(`${app.url}/api/meter`, { headers: { origin: app.url } });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('access-control-allow-origin'), null);
  assert.match(own.headers.get('content-security-policy')!, /connect-src 'self'/);
  const rebound = await new Promise<number>((resolve) => {
    request(`${app.url}/api/meter`, { headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode!); }).end();
  });
  assert.equal(rebound, 403);
  assert.equal((await fetch(`${app.url}/..%2f..%2fpackage.json`)).status, 404);
});
