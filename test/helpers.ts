import type { AddressInfo } from 'node:net';
import { createApp, type AppOptions } from '../src/server/app.ts';
import { openDatabase } from '../src/server/db.ts';

export async function startApp(options: Partial<AppOptions> = {}) {
  const db = options.db ?? openDatabase();
  const server = createApp({ ...options, db });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const close = () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  return { url, db, close };
}
