import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const MAX_QUERY_LENGTH = 120;
export const MAX_RESULTS = 6;
export const SNIPPET_LENGTH = 240;

interface Row {
  id: string; kind: string; title: string; date: string; source: string; body: string; gap: string;
}

const STOP_WORDS = new Set(['the', 'and', 'for', 'are', 'does', 'what', 'with', 'about', 'evidence', 'that', 'this', 'from', 'how', 'why', 'did', 'was']);
const COLUMNS = 'id, kind, title, date, source, body, gap';

/** A content hash lets a reader check that a cited note is the text the tool returned. */
export const contentHash = (body: string): string => createHash('sha256').update(body, 'utf8').digest('hex');

const summary = ({ body, ...note }: Row) => ({ ...note, sha256: contentHash(body) });

export function searchNotes(db: DatabaseSync, query: string, limit: number) {
  const words = [...new Set(query.toLowerCase().match(/[a-z0-9]+/g) ?? [])]
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
  const rows = db.prepare(`SELECT ${COLUMNS} FROM notes WHERE public = 1 ORDER BY id`).all() as unknown as Row[];
  return rows
    .map((row) => {
      const head = row.title.toLowerCase();
      const body = row.body.toLowerCase();
      const score = words.reduce((sum, word) => sum + (head.includes(word) ? 3 : 0) + (body.includes(word) ? 1 : 0), 0);
      return { row, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id))
    .slice(0, limit)
    .map(({ row }) => ({ ...summary(row), snippet: row.body.slice(0, SNIPPET_LENGTH) }));
}

export function getNote(db: DatabaseSync, id: string) {
  const row = db.prepare(`SELECT ${COLUMNS} FROM notes WHERE id = ? AND public = 1`).get(id) as unknown as Row | undefined;
  return row ? { ...summary(row), body: row.body } : null;
}
