/**
 * Read only adapters for Prometheus, Loki and Tempo. Each source has one configured base URL, fixed
 * paths and fixed query templates: a request can only choose an allowlisted service, a time window and a
 * hexadecimal trace ID. Written against the documented HTTP APIs; not verified against live servers.
 */
import type { Data, Filters, LogLine, Series, SourceName, Span } from '../shared/signals.ts';

export interface SourceConfig {
  prometheus?: string;
  loki?: string;
  tempo?: string;
  grafana?: string;
  grafanaUids?: Partial<Record<SourceName, string>>;
  services: string[];
  lokiLabel: string;
  timeoutMs: number;
}

export const DEFAULT_SERVICES = ['checkout-api', 'payment-gateway'];
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'host.docker.internal']);
export const MAX_RESPONSE_BYTES = 1024 * 1024;
export const LIMITS = { series: 5, points: 120, logs: 200, traces: 20, spans: 100, line: 500 };

function baseUrl(value: string | undefined, name: string, localOnly: boolean): string | undefined {
  if (!value) return undefined;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must be a plain http(s) URL without credentials, query or fragment`);
  }
  if (localOnly && !LOCAL_HOSTS.has(url.hostname)) throw new Error(`${name} must point to this machine`);
  return url.href.replace(/\/$/, '');
}

export function sourceConfig(env: Record<string, string | undefined>): SourceConfig {
  const services = env.SERVICES ? env.SERVICES.split(',').map((s) => s.trim()) : DEFAULT_SERVICES;
  if (!services.length || !services.every((s) => /^[A-Za-z0-9_.-]{1,64}$/.test(s))) throw new Error('SERVICES has an invalid name');
  const lokiLabel = env.LOKI_SERVICE_LABEL ?? 'service_name';
  if (!/^[A-Za-z_]\w{0,63}$/.test(lokiLabel)) throw new Error('LOKI_SERVICE_LABEL is not a label name');
  const timeoutMs = Number(env.SOURCE_TIMEOUT_MS ?? 3000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30_000) throw new Error('SOURCE_TIMEOUT_MS must be 100 to 30000');
  return {
    prometheus: baseUrl(env.PROMETHEUS_URL, 'PROMETHEUS_URL', true),
    loki: baseUrl(env.LOKI_URL, 'LOKI_URL', true),
    tempo: baseUrl(env.TEMPO_URL, 'TEMPO_URL', true),
    grafana: baseUrl(env.GRAFANA_URL, 'GRAFANA_URL', false), // only ever a link the person clicks
    grafanaUids: { metrics: env.GRAFANA_PROMETHEUS_UID, logs: env.GRAFANA_LOKI_UID, traces: env.GRAFANA_TEMPO_UID },
    services, lokiLabel, timeoutMs,
  };
}

export class SourceError extends Error {}

/** One bounded GET: no redirects, a deadline and a size cap. */
async function getJson(url: string, timeoutMs: number): Promise<any> {
  try {
    const response = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SourceError(`the source answered HTTP ${response.status}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
      const chunk: Uint8Array = part.value;
      size += chunk.length;
      if (size > MAX_RESPONSE_BYTES) {
        await reader!.cancel();
        throw new SourceError('the response is larger than 1 MiB; narrow the window');
      }
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof SourceError) throw error;
    if (error instanceof Error && error.name === 'TimeoutError') throw new SourceError(`no answer within ${timeoutMs} ms`);
    // The underlying message can name internal addresses, so it is not passed on.
    throw new SourceError('could not read the source');
  }
}

const list = (value: unknown): any[] => {
  if (!Array.isArray(value)) throw new SourceError('unexpected response shape');
  return value;
};
export const traceIdIn = (line: string) => /\btrace_?id["']?\s*[=:]\s*["']?([0-9a-f]{16,32})\b/i.exec(line)?.[1]?.toLowerCase();

export function queries(config: SourceConfig, { service, traceId }: Filters) {
  return {
    metrics: [
      { name: 'p95 latency', unit: 's', expr: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{service="${service}"}[5m])))` },
      { name: '5xx ratio', unit: 'ratio', expr: `sum(rate(http_requests_total{service="${service}",status=~"5.."}[5m])) / sum(rate(http_requests_total{service="${service}"}[5m]))` },
    ],
    logs: `{${config.lokiLabel}="${service}"}${traceId ? ` |= "${traceId}"` : ''}`,
    traces: `{ resource.service.name = "${service}" }`,
  };
}

async function metrics(config: SourceConfig, filters: Filters): Promise<Series[]> {
  const step = Math.max(15, Math.ceil((filters.to - filters.from) / 1000 / LIMITS.points));
  return Promise.all(queries(config, filters).metrics.map(async ({ name, unit, expr }) => {
    const params = new URLSearchParams({ query: expr, start: String(filters.from / 1000), end: String(filters.to / 1000), step: String(step) });
    const body = await getJson(`${config.prometheus}/api/v1/query_range?${params}`, config.timeoutMs);
    const values = list(body?.data?.result)[0]?.values ?? [];
    const points = list(values).slice(-LIMITS.points).map(([at, v]): [number, number] => [Number(at) * 1000, Number(v)]);
    return { name, unit, points: points.filter(([, v]) => Number.isFinite(v)) };
  }));
}

async function logs(config: SourceConfig, filters: Filters): Promise<LogLine[]> {
  const params = new URLSearchParams({
    query: queries(config, filters).logs, limit: String(LIMITS.logs), direction: 'backward',
    start: `${filters.from}000000`, end: `${filters.to}000000`,
  });
  const body = await getJson(`${config.loki}/loki/api/v1/query_range?${params}`, config.timeoutMs);
  return list(body?.data?.result).flatMap((stream) => list(stream?.values).map(([ns, text]): LogLine => {
    const line = String(text).slice(0, LIMITS.line);
    return { at: Number(String(ns).slice(0, -6)), service: filters.service, line, traceId: traceIdIn(line) };
  })).sort((a, b) => a.at - b.at).slice(-LIMITS.logs);
}

/** Tempo's JSON carries span and trace IDs in base64. */
const hex = (id: unknown) => {
  const text = String(id ?? '');
  return /^([0-9a-f]{16}|[0-9a-f]{32})$/i.test(text) ? text.toLowerCase() : Buffer.from(text, 'base64').toString('hex');
};

async function traces(config: SourceConfig, filters: Filters): Promise<Span[]> {
  if (!filters.traceId) {
    const params = new URLSearchParams({
      q: queries(config, filters).traces, limit: String(LIMITS.traces),
      start: String(Math.floor(filters.from / 1000)), end: String(Math.ceil(filters.to / 1000)),
    });
    const body = await getJson(`${config.tempo}/api/search?${params}`, config.timeoutMs);
    return list(body?.traces ?? []).slice(0, LIMITS.traces).map((trace): Span => ({
      traceId: String(trace.traceID).toLowerCase().padStart(32, '0'), spanId: '',
      service: String(trace.rootServiceName ?? filters.service), name: String(trace.rootTraceName ?? 'trace').slice(0, LIMITS.line),
      at: Number(BigInt(trace.startTimeUnixNano ?? 0) / 1_000_000n), durationMs: Number(trace.durationMs ?? 0), error: false,
    }));
  }
  const body = await getJson(`${config.tempo}/api/traces/${filters.traceId}`, config.timeoutMs);
  return list(body?.batches ?? body?.resourceSpans).flatMap((batch) => {
    const name = batch?.resource?.attributes?.find((a: any) => a.key === 'service.name')?.value?.stringValue ?? 'unknown';
    return (batch?.scopeSpans ?? batch?.instrumentationLibrarySpans ?? []).flatMap((scope: any) => list(scope.spans).map((span): Span => {
      const start = BigInt(span.startTimeUnixNano);
      return {
        traceId: hex(span.traceId), spanId: hex(span.spanId), service: String(name), name: String(span.name).slice(0, LIMITS.line),
        at: Number(start / 1_000_000n), durationMs: Number((BigInt(span.endTimeUnixNano) - start) / 1_000_000n),
        error: span.status?.code === 2 || span.status?.code === 'STATUS_CODE_ERROR',
      };
    }));
  }).slice(0, LIMITS.spans).filter((span) => span.at >= filters.from && span.at <= filters.to);
}

export const ADAPTERS = {
  metrics: { url: (c: SourceConfig) => c.prometheus, read: metrics },
  logs: { url: (c: SourceConfig) => c.loki, read: logs },
  traces: { url: (c: SourceConfig) => c.tempo, read: traces },
} as const;
