import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { join, normalize, extname, sep } from 'node:path';
import { getNote } from './catalog.ts';
import { handleMcp } from './mcp.ts';
import { createMeter, type MeterOptions } from './meter.ts';
import { parseFilters, readSignals } from './signals.ts';
import { sourceConfig, type SourceConfig } from './sources.ts';
import { InvalidRequest } from './tools.ts';

const PUBLIC_DIR = fileURLToPath(new URL('../../public/', import.meta.url));
const MAX_BODY_BYTES = 8 * 1024;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

/** `connect-src 'self'` also blocks the SDK's on-page web account sign ins: only the wallet path works. */
const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export interface AppOptions extends MeterOptions {
  db: DatabaseSync;
  sources?: SourceConfig;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'json_required');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'body_too_large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

/** Local origins only. The Host check also stops DNS rebinding. */
export function isLocalRequest(host: string | undefined, origin: string | undefined): boolean {
  if (!host || !/^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host)) return false;
  return origin === undefined || origin === `http://${host}`;
}

export function createApp({ db, sources = sourceConfig({}), ...meterOptions }: AppOptions) {
  const meter = createMeter(db, meterOptions);

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { host, origin } = req.headers;
    // Same origin needs no CORS headers, so none are ever sent; other origins are refused outright.
    if (!isLocalRequest(host, origin)) return json(res, 403, { error: 'forbidden_origin' });
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');

    if (pathname === '/mcp') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' });
      const body = await readJson(req);
      if (Array.isArray(body)) throw new HttpError(400, 'batch_not_supported');
      return handleMcp(req, res, body, meter);
    }
    if (pathname === '/api/meter/tool-calls' && req.method === 'POST') {
      const body = (await readJson(req)) as { tool?: unknown; arguments?: unknown } | null;
      const key = req.headers['idempotency-key'];
      if (key === undefined) return json(res, 400, { error: 'invalid_request', message: 'Idempotency-Key header is required' });
      const { status, ...outcome } = meter.call(body?.tool, body?.arguments, key);
      const retry = 'retryAfterSeconds' in outcome ? { 'retry-after': String(outcome.retryAfterSeconds) } : undefined;
      return json(res, status, outcome, retry);
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'method_not_allowed' });
    if (pathname === '/api/signals') {
      try {
        const filters = parseFilters(new URL(req.url!, 'http://localhost').searchParams, sources);
        return json(res, 200, await readSignals(sources, filters));
      } catch (error) {
        if (error instanceof InvalidRequest) return json(res, 400, { error: 'invalid_request', message: error.message });
        throw error;
      }
    }
    if (pathname === '/api/meter') return json(res, 200, meter.usage());
    if (pathname.startsWith('/api/notes/')) {
      const id = pathname.slice('/api/notes/'.length);
      if (!/^EV-\d{3}$/.test(id)) return json(res, 400, { error: 'invalid_request' });
      const note = getNote(db, id);
      return note ? json(res, 200, { note }) : json(res, 404, { error: 'not_found' });
    }
    return serveStatic(res, pathname);
  }

  return createServer((req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) return res.end();
      if (error instanceof HttpError) return json(res, error.status, { error: error.message });
      console.error('request failed', error instanceof Error ? error.name : 'unknown');
      json(res, 500, { error: 'internal_error' });
    });
  });
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  const path = normalize(join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname));
  const type = TYPES[extname(path)];
  if (!path.startsWith(PUBLIC_DIR.endsWith(sep) ? PUBLIC_DIR : PUBLIC_DIR + sep) || !type) {
    return json(res, 404, { error: 'not_found' });
  }
  try {
    const file = await readFile(path);
    res.writeHead(200, { 'content-type': type }).end(file);
  } catch {
    json(res, 404, { error: 'not_found' });
  }
}
