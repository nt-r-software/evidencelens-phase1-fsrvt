import { createApp } from './app.ts';
import { openDatabase } from './db.ts';
import { sourceConfig } from './sources.ts';

const port = Number(process.env.PORT ?? 3000);
// Loopback by default. Docker sets 0.0.0.0 inside the container and publishes on the host's loopback only.
const host = process.env.HOST ?? '127.0.0.1';
const limit = Number(process.env.TOOL_CALL_LIMIT ?? 30);
if (!Number.isInteger(limit) || limit < 1) throw new Error('TOOL_CALL_LIMIT must be a positive integer');

const db = openDatabase(process.env.DATABASE_PATH ?? 'data/evidencelens.db');
createApp({ db, limit, sources: sourceConfig(process.env) }).listen(port, host, () => console.log(`EvidenceLens on http://localhost:${port}`));
