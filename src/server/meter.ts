import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { InvalidRequest, executeTool, parseToolRequest, type Executor } from './tools.ts';

export interface MeterOptions {
  limit?: number;
  windowMs?: number;
  now?: () => number;
  execute?: Executor;
}

export type MeterOutcome =
  | { status: 200; replayed: boolean; result: unknown; usage: Usage }
  | { status: 400; error: 'invalid_request'; message: string }
  | { status: 409; error: 'idempotency_key_reused' }
  | { status: 429; error: 'rate_limited'; retryAfterSeconds: number; usage: Usage }
  | { status: 503; error: 'tool_failed' };

export interface Usage { used: number; limit: number; remaining: number; windowSeconds: number }

const KEY = /^[A-Za-z0-9_+/=-]{8,128}$/;
const RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Server side count of tool calls, the only enforcement point for both MCP and HTTP.
 * The limit is global to this local server (there are no user accounts). This is not billing.
 */
export function createMeter(db: DatabaseSync, options: MeterOptions = {}) {
  const { limit = 30, windowMs = 10 * 60 * 1000, now = Date.now, execute = executeTool } = options;
  const countSince = db.prepare('SELECT COUNT(*) AS used, MIN(at) AS oldest FROM tool_calls WHERE at > ?');
  const find = db.prepare('SELECT request_hash, result FROM tool_calls WHERE idempotency_key = ?');
  const insert = db.prepare('INSERT INTO tool_calls VALUES (?, ?, ?, ?, ?)');
  const prune = db.prepare('DELETE FROM tool_calls WHERE at <= ?');

  const window = () => countSince.get(now() - windowMs) as { used: number; oldest: number | null };
  const usage = (): Usage => {
    const { used } = window();
    return { used, limit, remaining: Math.max(0, limit - used), windowSeconds: windowMs / 1000 };
  };

  function call(tool: unknown, args: unknown, idempotencyKey?: unknown): MeterOutcome {
    let request;
    try {
      request = parseToolRequest(tool, args);
      if (idempotencyKey !== undefined && (typeof idempotencyKey !== 'string' || !KEY.test(idempotencyKey))) {
        throw new InvalidRequest('idempotency key must be 8 to 128 URL safe characters');
      }
    } catch (error) {
      if (error instanceof InvalidRequest) return { status: 400, error: 'invalid_request', message: error.message };
      throw error;
    }
    const key = (idempotencyKey as string | undefined) ?? randomUUID();
    // Only a hash of the arguments is stored, never the query text.
    const hash = createHash('sha256').update(JSON.stringify([request.tool, request.args])).digest('hex');
    try {
      db.exec('BEGIN IMMEDIATE');
      try {
        prune.run(now() - Math.max(RETENTION_MS, windowMs));
        const seen = find.get(key) as { request_hash: string; result: string } | undefined;
        if (seen) {
          if (seen.request_hash !== hash) return { status: 409, error: 'idempotency_key_reused' };
          return { status: 200, replayed: true, result: JSON.parse(seen.result), usage: usage() };
        }
        const { used, oldest } = window();
        if (used >= limit) {
          const retryAfterSeconds = Math.max(1, Math.ceil(((oldest ?? now()) + windowMs - now()) / 1000));
          return { status: 429, error: 'rate_limited', retryAfterSeconds, usage: usage() };
        }
        const result = execute(db, request);
        insert.run(key, request.tool, hash, JSON.stringify(result), now());
        return { status: 200, replayed: false, result, usage: usage() };
      } finally {
        db.exec('COMMIT');
      }
    } catch {
      // A failed execution inserted nothing, so it consumes no quota. Details stay on the server.
      return { status: 503, error: 'tool_failed' };
    }
  }

  return { call, usage };
}

export type Meter = ReturnType<typeof createMeter>;
