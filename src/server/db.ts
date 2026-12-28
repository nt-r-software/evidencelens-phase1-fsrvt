import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED } from './seed.ts';

export function openDatabase(path = ':memory:'): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, kind TEXT NOT NULL, date TEXT NOT NULL,
      source TEXT NOT NULL, body TEXT NOT NULL, gap TEXT NOT NULL, public INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tool_calls (
      idempotency_key TEXT PRIMARY KEY, tool TEXT NOT NULL, request_hash TEXT NOT NULL,
      result TEXT NOT NULL, at INTEGER NOT NULL
    );
  `);
  const insert = db.prepare('INSERT OR REPLACE INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  for (const n of SEED) insert.run(n.id, n.title, n.kind, n.date, n.source, n.body, n.gap, n.public);
  return db;
}
