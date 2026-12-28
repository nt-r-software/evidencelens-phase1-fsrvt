/** FICTIONAL signals for the same invented incident as the evidence notes. Used only when no source is configured. */
import type { Data, Filters, LogLine, Span } from '../shared/signals.ts';

const at = (time: string) => Date.parse(`2026-03-14T${time}Z`);
export const DEMO_WINDOW = { from: at('13:45:00'), to: at('14:25:00') };
export const DEMO_DEPLOYMENT = { at: at('13:55:00'), service: 'checkout-api', text: 'Release 14-2 finished (evidence EV-003)' };
const A = 'a'.repeat(31) + '1', B = 'b'.repeat(31) + '2';

const series = (name: string, unit: string, values: number[]) => ({
  name, unit, points: values.map((value, i): [number, number] => [DEMO_WINDOW.from + i * 5 * 60_000, value]),
});
const log = (time: string, service: string, line: string, traceId?: string): LogLine =>
  ({ at: at(time), service, line: traceId ? `${line} trace_id=${traceId}` : line, traceId });
const span = (traceId: string, spanId: string, service: string, name: string, time: string, durationMs: number, error = false): Span =>
  ({ traceId, spanId, service, name, at: at(time), durationMs, error });

const METRICS: Record<string, Data['metrics']> = {
  'checkout-api': [
    series('p95 latency', 's', [0.18, 0.18, 0.19, 0.18, 2.4, 2.3, 2.2, 0.9, 0.2]),
    series('5xx ratio', 'ratio', [0.002, 0.002, 0.002, 0.003, 0.07, 0.068, 0.061, 0.02, 0.002]),
  ],
  'payment-gateway': [
    series('p95 latency', 's', [0.3, 0.31, 0.3, 0.33, 0.35, 0.34, 0.32, 0.31, 0.3]),
    series('5xx ratio', 'ratio', [0.001, 0.001, 0.001, 0.001, 0.002, 0.002, 0.001, 0.001, 0.001]),
  ],
};
const LOGS: LogLine[] = [
  log('13:55:04', 'checkout-api', 'level=info release 14-2 started'),
  log('14:02:11', 'checkout-api', 'level=error timeout acquiring connection from pool', A),
  log('14:02:40', 'payment-gateway', 'level=warn provider call slow', B),
  log('14:03:05', 'checkout-api', 'level=warn retrying payment provider call', B),
  log('14:07:52', 'checkout-api', 'level=error timeout acquiring connection from pool', B),
];
const SPANS: Span[] = [
  span(A, '1111111111111111', 'checkout-api', 'POST /checkout', '14:02:09', 2100, true),
  span(A, '2222222222222222', 'checkout-api', 'db.pool.acquire', '14:02:09', 2000, true),
  span(B, '3333333333333333', 'checkout-api', 'POST /checkout', '14:02:38', 2600, true),
  span(B, '4444444444444444', 'payment-gateway', 'provider.charge', '14:02:39', 900),
];

export function demoSignals({ service, from, to, traceId }: Filters): Data {
  const inWindow = (time: number) => time >= from && time <= to;
  // A trace ID follows the request across services; without one the service filter applies.
  const spans = SPANS.filter((s) => inWindow(s.at) && (traceId ? s.traceId === traceId : s.service === service));
  return {
    metrics: (METRICS[service] ?? []).map((s) => ({ ...s, points: s.points.filter(([time]) => inWindow(time)) })),
    logs: LOGS.filter((l) => inWindow(l.at) && l.service === service && (!traceId || l.traceId === traceId)),
    traces: spans,
  };
}
