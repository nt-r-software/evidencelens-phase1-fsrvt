/**
 * Mechanical citation check: does a cited ID belong to the sources returned for this answer?
 * It says nothing about whether the passage supports the claim, or whether either is true.
 */
export interface Source {
  id: string;
  kind: string;
  title: string;
  source: string;
  date: string;
  sha256: string;
  gap: string;
  /** The passage a tool returned: the full note from get_note, otherwise the search snippet. */
  passage: string;
  via: 'search_notes' | 'get_note';
}

export interface CitationCheck {
  /** Cited IDs found among the sources of this answer. */
  matched: string[];
  /** Cited IDs that no tool returned for this answer. */
  unknown: string[];
}

/**
 * Any mention of an evidence ID counts as a citation, bracketed or grouped. A badly formed or invented ID
 * is flagged instead of ignored.
 */
export const CITATION = /\b(EV[-–‑_]?\d+)\b/gi;

export function citedIds(text: string): string[] {
  return [...new Set([...text.matchAll(CITATION)].map((match) => match[1]!))];
}

export function checkCitations(answer: string, sources: ReadonlyMap<string, Source>): CitationCheck {
  const cited = citedIds(answer);
  return { matched: cited.filter((id) => sources.has(id)), unknown: cited.filter((id) => !sources.has(id)) };
}

/** Adds the sources in one tool result (JSON text of search_notes or get_note) to those of this answer. */
export function collectSources(result: string, sources: Map<string, Source>): void {
  let value: { results?: Record<string, string>[]; note?: Record<string, string> | null };
  try {
    value = JSON.parse(result);
  } catch {
    return; // A tool error is plain text and adds no source.
  }
  const read = (note: Record<string, string>, via: Source['via']) => {
    const { id, kind, title, source, date, sha256, gap = '', body, snippet } = note;
    if (typeof id !== 'string' || (via === 'search_notes' && sources.get(id)?.via === 'get_note')) return;
    sources.set(id, { id, kind: kind!, title: title!, source: source!, date: date!, sha256: sha256!, gap,
      passage: (via === 'get_note' ? body : snippet) ?? '', via });
  };
  for (const note of value?.results ?? []) read(note, 'search_notes');
  if (value?.note) read(value.note, 'get_note');
}
