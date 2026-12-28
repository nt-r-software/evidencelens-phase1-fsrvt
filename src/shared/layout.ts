/** Board layout: panel order, width in grid columns, height in pixels and visibility. Pure functions. */
export const PANELS = ['timeline', 'metrics', 'logs', 'traces', 'investigate', 'answer', 'ai', 'usage'] as const;
export type PanelId = (typeof PANELS)[number];
export interface Panel { id: PanelId; w: number; h: number; hidden: boolean }

export const STORAGE_KEY = 'workbench.layout.v1';
export const MIN_W = 3, MAX_W = 12, MIN_H = 180, MAX_H = 1200;

const SIZES: Record<PanelId, [number, number]> = {
  timeline: [8, 420], metrics: [4, 420], logs: [6, 340], traces: [6, 340],
  investigate: [5, 560], answer: [7, 560], ai: [6, 280], usage: [6, 280],
};

export const defaultLayout = (): Panel[] => PANELS.map((id) => ({ id, w: SIZES[id][0], h: SIZES[id][1], hidden: false }));

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

/** Reads a stored layout. Anything unreadable or unknown falls back to the default. */
export function parseLayout(raw: string | null): Panel[] {
  let stored: unknown;
  try {
    stored = JSON.parse(raw ?? 'null');
  } catch {
    return defaultLayout();
  }
  if (!Array.isArray(stored)) return defaultLayout();
  const panels = new Map<PanelId, Panel>();
  for (const item of stored as Partial<Panel>[]) {
    const id = item?.id;
    if (!id || !PANELS.includes(id) || panels.has(id)) continue;
    panels.set(id, { id, w: clamp(item.w, MIN_W, MAX_W, SIZES[id][0]), h: clamp(item.h, MIN_H, MAX_H, SIZES[id][1]), hidden: item.hidden === true });
  }
  return [...panels.values(), ...defaultLayout().filter((panel) => !panels.has(panel.id))];
}

export function movePanel(layout: Panel[], id: PanelId, toIndex: number): Panel[] {
  const next = layout.filter((panel) => panel.id !== id);
  const panel = layout.find((item) => item.id === id);
  if (panel) next.splice(Math.min(next.length, Math.max(0, toIndex)), 0, panel);
  return next;
}

export const updatePanel = (layout: Panel[], id: PanelId, change: Partial<Omit<Panel, 'id'>>): Panel[] =>
  layout.map((panel) => (panel.id === id
    ? { ...panel, ...change, w: clamp(change.w, MIN_W, MAX_W, panel.w), h: clamp(change.h, MIN_H, MAX_H, panel.h) }
    : panel));
