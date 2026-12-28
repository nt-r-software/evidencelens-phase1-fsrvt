import type { Signals } from '../shared/signals.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const service = $<HTMLSelectElement>('service');
const from = $<HTMLInputElement>('from');
const to = $<HTMLInputElement>('to');
const traceId = $<HTMLInputElement>('trace-id');
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19);
let latest = 0;

/** Source text is inserted as text nodes only. */
function element(tag: string, text = '', className = ''): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function row(at: number, kind: string, name: string, text: string, trace?: string): HTMLElement {
  const item = element('li');
  const time = element('time', new Date(at).toISOString().slice(11, 19));
  time.setAttribute('datetime', new Date(at).toISOString());
  item.append(time, element('span', kind, 'badge'), element('strong', `${name} `), document.createTextNode(text));
  if (trace) {
    const link = element('button', `trace ${trace.slice(0, 8)}…`, 'link trace-link');
    link.setAttribute('type', 'button');
    link.setAttribute('aria-label', `Filter by trace ${trace}`);
    link.addEventListener('click', () => { traceId.value = trace; void load(); });
    item.append(' ', link);
  }
  return item;
}

function chart(series: Signals['metrics'][number]): HTMLElement {
  const figure = element('figure');
  const values = series.points.map(([, v]) => v);
  if (!values.length) return element('p', `${series.name}: no samples in this window.`);
  const max = Math.max(...values) || 1;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 100 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  line.setAttribute('points', values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 100},${38 - (v / max) * 36}`).join(' '));
  svg.append(line);
  figure.append(element('figcaption', `${series.name} (${series.unit}): max ${+max.toFixed(4)}, last ${+values.at(-1)!.toFixed(4)}`), svg);
  return figure;
}

function show(signals: Signals): void {
  $('data-mode').textContent = signals.demo
    ? 'DEMO DATA: every signal shown is fictional. No source is configured.'
    : 'Configured local sources. Read only.';
  $('data-mode').dataset.tone = signals.demo ? 'demo' : 'ok';
  for (const [name, source] of Object.entries(signals.sources)) {
    const state = $(`${name}-state`);
    state.replaceChildren(document.createTextNode(
      source.state === 'error' ? `Source error: ${source.message}. Other sources are unaffected.`
      : `${source.message}${source.truncated ? ' (limit reached: more may exist)' : ''}`));
    state.dataset.tone = source.state === 'error' ? 'bad' : source.state === 'demo' ? 'demo' : source.state === 'ok' ? 'ok' : 'off';
    if (source.grafana) {
      const link = element('a', ' Open in Grafana') as HTMLAnchorElement;
      link.href = source.grafana;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      state.append(link);
    }
  }
  const empty = (items: HTMLElement[], text: string) => (items.length ? items : [element('li', text)]);
  const notes = signals.filters.traceId ? [element('p', 'Metrics are for the whole service; they cannot be filtered by trace.', 'note')] : [];
  $('metrics').replaceChildren(...notes, ...signals.metrics.map(chart));
  $('logs').replaceChildren(...empty(signals.logs.map((l) => row(l.at, 'log', l.service, l.line, l.traceId)), 'No log lines to show.'));
  $('traces').replaceChildren(...empty(signals.traces.map((s) =>
    row(s.at, s.error ? 'error' : 'span', s.service, `${s.name}, ${s.durationMs} ms`, s.traceId)), 'No traces to show.'));
  $('timeline').replaceChildren(...empty(signals.timeline.map((e) => row(e.at, e.kind, e.service, e.text, e.traceId)), 'No events for these filters.'));
}

async function load(initial = false): Promise<void> {
  const request = ++latest;
  const params = new URLSearchParams();
  if (!initial) {
    params.set('service', service.value);
    params.set('from', `${from.value}Z`);
    params.set('to', `${to.value}Z`);
    if (traceId.value.trim()) params.set('traceId', traceId.value.trim());
  }
  $('filter-error').textContent = '';
  try {
    const response = await fetch(`/api/signals?${params}`);
    const body = await response.json();
    if (request !== latest) return; // A newer filter was applied.
    if (!response.ok) throw new Error(body.message ?? body.error);
    const signals = body as Signals;
    if (initial) {
      service.replaceChildren(...signals.services.map((name) => new Option(name, name)));
      from.value = utc(signals.filters.from);
      to.value = utc(signals.filters.to);
    }
    show(signals);
  } catch (error) {
    if (request !== latest) return;
    $('filter-error').textContent = `Could not load signals: ${(error as Error).message}`;
    for (const id of ['metrics', 'logs', 'traces', 'timeline']) $(id).replaceChildren();
    for (const id of ['metrics-state', 'logs-state', 'traces-state']) $(id).textContent = 'Not loaded';
  }
}

export function startSignals(): void {
  $('filters').addEventListener('submit', (event) => { event.preventDefault(); void load(); });
  void load(true);
}
