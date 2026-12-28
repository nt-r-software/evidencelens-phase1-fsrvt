import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { sourceConfig } from '../src/server/sources.ts';
import { defaultLayout, movePanel, parseLayout, updatePanel } from '../src/shared/layout.ts';
import type { Signals } from '../src/shared/signals.ts';
import { startApp } from './helpers.ts';

const A = 'a'.repeat(31) + '1';
const WINDOW = 'from=2026-03-14T13:45:00Z&to=2026-03-14T14:25:00Z';

async function app(t: TestContext, env: Record<string, string> = {}) {
  const started = await startApp({ sources: sourceConfig(env) });
  t.after(started.close);
  return async (query = '') => {
    const response = await fetch(`${started.url}/api/signals?${query}`);
    return { status: response.status, body: (await response.json()) as Signals };
  };
}

/** A local stand-in for a source, recording what reaches it. */
async function stub(t: TestContext, handler: RequestListener) {
  const requests: { method: string; url: URL }[] = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method!, url: new URL(req.url!, 'http://stub') });
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}
const reply = (body: unknown, status = 200): RequestListener => (_req, res) => {
  res.writeHead(status, { 'content-type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body));
};
const sample = Date.parse('2026-03-14T14:00:00Z');

test('demo mode is marked, correlated and makes no outbound request', async (t) => {
  const get = await app(t);
  const real = globalThis.fetch;
  const fetched: string[] = [];
  t.mock.method(globalThis, 'fetch', (input: any, init?: RequestInit) => { fetched.push(String(input)); return real(input, init); });
  const { body } = await get();
  assert.equal(body.demo, true);
  assert.ok(Object.values(body.sources).every((source) => source.state === 'demo'));
  assert.deepEqual([...new Set(body.timeline.map((e) => e.kind))].sort(), ['deployment', 'log', 'metric', 'span']);
  assert.deepEqual(body.timeline.map((e) => e.at), body.timeline.map((e) => e.at).toSorted((a, b) => a - b));
  assert.equal(fetched.length, 1); // the test's own request to the app
});

test('filters: service, window and trace ID', async (t) => {
  const get = await app(t);
  const other = (await get('service=payment-gateway')).body;
  assert.ok(other.logs.length && other.logs.every((line) => line.service === 'payment-gateway'));
  const early = (await get('from=2026-03-14T13:45:00Z&to=2026-03-14T14:00:00Z')).body;
  assert.equal(early.traces.length, 0);
  assert.ok(early.timeline.every((e) => e.at <= Date.parse('2026-03-14T14:00:00Z')));
  const traced = (await get(`traceId=${A}&${WINDOW}`)).body;
  assert.ok(traced.logs.every((line) => line.traceId === A));
  assert.ok(traced.traces.length === 2 && traced.traces.every((span) => span.traceId === A));
  assert.ok(traced.timeline.filter((e) => e.kind !== 'metric').every((e) => e.traceId === A));
  for (const bad of ['service=evil', 'traceId=%22%7D', 'from=x', 'query=up', 'from=2026-03-01T00:00:00Z&to=2026-03-14T00:00:00Z']) {
    assert.equal((await get(bad)).status, 400, bad);
  }
});

test('configured sources: fixed GET paths, and one failing source leaves the others', async (t) => {
  const prometheus = await stub(t, reply({ status: 'success', data: { result: [{ values: [[sample / 1000, '0.2'], [sample / 1000 + 60, '2']] }] } }));
  const loki = await stub(t, reply({ error: 'boom' }, 500));
  const tempo = await stub(t, () => {}); // never answers
  const get = await app(t, {
    PROMETHEUS_URL: prometheus.url, LOKI_URL: loki.url, TEMPO_URL: tempo.url, SOURCE_TIMEOUT_MS: '200',
    GRAFANA_URL: 'http://localhost:3001', GRAFANA_PROMETHEUS_UID: 'prom',
  });
  const { body } = await get(WINDOW);
  assert.equal(body.demo, false);
  assert.equal(body.sources.metrics.state, 'ok');
  assert.match(body.sources.logs.message, /HTTP 500/);
  assert.match(body.sources.traces.message, /within 200 ms/);
  assert.equal(body.metrics.length, 2);
  assert.deepEqual([body.logs, body.traces], [[], []]); // no demo data mixed in
  assert.deepEqual(body.timeline.map((e) => e.kind), ['metric', 'metric']);
  assert.match(body.sources.metrics.grafana!, /^http:\/\/localhost:3001\/explore\?schemaVersion=1&panes=/);
  assert.equal(body.sources.logs.grafana, 'http://localhost:3001/explore');
  const all = [...prometheus.requests, ...loki.requests, ...tempo.requests];
  assert.ok(all.every((r) => r.method === 'GET'));
  assert.deepEqual([...new Set(all.map((r) => r.url.pathname))].sort(), ['/api/search', '/api/v1/query_range', '/loki/api/v1/query_range']);
});

test('adapters parse Loki and Tempo, filter by trace, and refuse redirects and oversized bodies', async (t) => {
  const loki = await stub(t, reply({ data: { result: [{ values: [[`${sample}000000`, `timeout trace_id=${A}`]] }] } }));
  const tempo = await stub(t, reply({ batches: [{
    resource: { attributes: [{ key: 'service.name', value: { stringValue: 'checkout-api' } }] },
    scopeSpans: [{ spans: [{ traceId: Buffer.from(A, 'hex').toString('base64'), spanId: Buffer.from('1'.repeat(16), 'hex').toString('base64'),
      name: 'POST /checkout', startTimeUnixNano: `${sample}000000`, endTimeUnixNano: `${sample + 1500}000000`, status: { code: 'STATUS_CODE_ERROR' } }] }],
  }] }));
  const huge = await stub(t, reply(`"${'x'.repeat(1_100_000)}"`));
  const get = await app(t, { PROMETHEUS_URL: huge.url, LOKI_URL: loki.url, TEMPO_URL: tempo.url });
  const { body } = await get(`traceId=${A}&${WINDOW}`);
  assert.equal(body.logs[0]!.traceId, A);
  assert.deepEqual([body.traces[0]!.traceId, body.traces[0]!.durationMs, body.traces[0]!.error], [A, 1500, true]);
  assert.equal(tempo.requests[0]!.url.pathname, `/api/traces/${A}`);
  assert.match(loki.requests[0]!.url.searchParams.get('query')!, new RegExp(`\\|= "${A}"`));
  assert.match(body.sources.metrics.message, /larger than 1 MiB/);

  const elsewhere = await stub(t, (_req, res) => { res.writeHead(302, { location: 'http://example.invalid/' }).end(); });
  const redirected = await app(t, { LOKI_URL: elsewhere.url });
  const result = (await redirected(WINDOW)).body;
  assert.equal(result.sources.logs.state, 'error');
  assert.equal(result.sources.metrics.state, 'not_configured');
});

test('only sources on this machine can be configured', () => {
  for (const url of ['http://example.com:9090', 'http://169.254.169.254', 'file:///etc/passwd', 'http://user:pw@localhost:9090']) {
    assert.throws(() => sourceConfig({ PROMETHEUS_URL: url }), url);
  }
  assert.throws(() => sourceConfig({ SERVICES: 'a"}' }));
});

test('layout: move, resize, remove, restore and corrupt storage', () => {
  let layout = movePanel(defaultLayout(), 'logs', 0);
  layout = updatePanel(layout, 'logs', { w: 99, h: 1, hidden: true });
  assert.deepEqual(parseLayout(JSON.stringify(layout))[0], { id: 'logs', w: 12, h: 180, hidden: true });
  assert.deepEqual(parseLayout('not json'), defaultLayout());
  assert.deepEqual(parseLayout('[{"id":"nope"}]'), defaultLayout());
});
