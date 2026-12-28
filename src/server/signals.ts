import { DEMO_DEPLOYMENT, DEMO_WINDOW, demoSignals } from './demo-signals.ts';
import type { Data, Filters, Signals, SourceName, SourceStatus, TimelineEvent } from '../shared/signals.ts';
import { ADAPTERS, LIMITS, SourceError, queries, type SourceConfig } from './sources.ts';
import { InvalidRequest } from './tools.ts';

const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const NAMES = Object.keys(ADAPTERS) as SourceName[];

export const isDemo = (config: SourceConfig) => NAMES.every((name) => !ADAPTERS[name].url(config));

export function parseFilters(params: URLSearchParams, config: SourceConfig): Filters {
  for (const key of params.keys()) {
    if (!['service', 'from', 'to', 'traceId'].includes(key)) throw new InvalidRequest('unknown filter');
  }
  const service = params.get('service') ?? config.services[0]!;
  if (!config.services.includes(service)) throw new InvalidRequest('service is not in the allowlist');
  const defaults = isDemo(config) ? DEMO_WINDOW : { from: Date.now() - 60 * 60 * 1000, to: Date.now() };
  const time = (key: 'from' | 'to') => (params.get(key) ? Date.parse(params.get(key)!) : defaults[key]);
  const from = time('from'), to = time('to');
  if (!(from >= 0 && to > from && to - from <= MAX_WINDOW_MS)) throw new InvalidRequest('the window must be valid and at most 24 hours');
  const traceId = params.get('traceId')?.trim().toLowerCase() || undefined;
  if (traceId && !/^([0-9a-f]{16}|[0-9a-f]{32})$/.test(traceId)) throw new InvalidRequest('trace ID must be 16 or 32 hex characters');
  return { service, from, to, traceId };
}

/** Correlation is by time and trace ID only. Order in time does not show cause. */
export function timeline(data: Data, filters: Filters, demo: boolean): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  for (const series of data.metrics) {
    // Fixed rule: the first sample at twice the first sample of the window or more.
    const [first, ...rest] = series.points;
    const jump = first && rest.find(([, value]) => value > 0 && value >= first[1] * 2);
    if (jump) events.push({ at: jump[0], kind: 'metric', service: filters.service, text: `${series.name} reached ${jump[1]} ${series.unit}, from ${first[1]} at the start of the window` });
  }
  for (const l of data.logs) events.push({ at: l.at, kind: 'log', service: l.service, text: l.line, traceId: l.traceId });
  for (const s of data.traces) events.push({ at: s.at, kind: 'span', service: s.service, text: `${s.name}, ${s.durationMs} ms${s.error ? ', error' : ''}`, traceId: s.traceId });
  const d = DEMO_DEPLOYMENT;
  if (demo && !filters.traceId && d.service === filters.service && d.at >= filters.from && d.at <= filters.to) {
    events.push({ at: d.at, kind: 'deployment', service: d.service, text: d.text });
  }
  return events.sort((a, b) => a.at - b.at);
}

function grafanaLink(config: SourceConfig, name: SourceName, filters: Filters): string | undefined {
  if (!config.grafana) return undefined;
  const uid = config.grafanaUids?.[name];
  if (!uid) return `${config.grafana}/explore`;
  const q = queries(config, filters);
  const query = name === 'metrics' ? { expr: q.metrics[0]!.expr }
    : name === 'logs' ? { expr: q.logs }
    : { queryType: 'traceql', query: filters.traceId ?? q.traces };
  const panes = { a: { datasource: uid, queries: [{ refId: 'A', ...query }], range: { from: String(filters.from), to: String(filters.to) } } };
  return `${config.grafana}/explore?${new URLSearchParams({ schemaVersion: '1', panes: JSON.stringify(panes) })}`;
}

/** Each source succeeds or fails on its own. Demo data is never mixed with configured sources. */
export async function readSignals(config: SourceConfig, filters: Filters): Promise<Signals> {
  const demo = isDemo(config);
  const data: Data = demo ? demoSignals(filters) : { metrics: [], logs: [], traces: [] };
  const sources = {} as Signals['sources'];
  await Promise.all(NAMES.map(async (name) => {
    const link = grafanaLink(config, name, filters);
    const done = (state: SourceStatus['state'], message: string, truncated = false) =>
      (sources[name] = { state, message, truncated, grafana: link });
    if (demo) return done('demo', 'Fictional demo data');
    if (!ADAPTERS[name].url(config)) return done('not_configured', 'Not configured');
    try {
      (data as any)[name] = await ADAPTERS[name].read(config, filters);
      const full = name === 'logs' ? data.logs.length >= LIMITS.logs : name === 'traces' && data.traces.length >= (filters.traceId ? LIMITS.spans : LIMITS.traces);
      done('ok', 'Read', full);
    } catch (error) {
      done('error', error instanceof SourceError ? error.message : 'unexpected response');
    }
  }));
  return { demo, filters, services: config.services, sources, ...data, timeline: timeline(data, filters, demo) };
}