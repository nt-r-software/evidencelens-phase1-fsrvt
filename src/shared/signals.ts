/** Shapes shared by the server's source adapters and the page. */
export type SourceName = 'metrics' | 'logs' | 'traces';
export interface Filters { service: string; from: number; to: number; traceId?: string }
export interface Series { name: string; unit: string; points: [number, number][] }
export interface LogLine { at: number; service: string; line: string; traceId?: string }
export interface Span { traceId: string; spanId: string; service: string; name: string; at: number; durationMs: number; error: boolean }
export interface Data { metrics: Series[]; logs: LogLine[]; traces: Span[] }
export interface TimelineEvent { at: number; kind: 'deployment' | 'metric' | 'log' | 'span'; service: string; text: string; traceId?: string }
export interface SourceStatus { state: 'demo' | 'ok' | 'error' | 'not_configured'; message: string; truncated: boolean; grafana?: string }
export interface Signals extends Data {
  demo: boolean;
  filters: Filters;
  services: string[];
  sources: Record<SourceName, SourceStatus>;
  timeline: TimelineEvent[];
}
