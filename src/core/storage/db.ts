import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.js';

export type SgaDb = BetterSQLite3Database<typeof schema>;
export { schema };

export interface OpenedDb {
  db: SgaDb;
  sqlite: Database.Database;
  close: () => void;
}

function migrationsFolder(): string {
  // src/core/storage/db.ts -> repo root/drizzle ; dist/core/storage/db.js -> repo root/drizzle
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '../../../drizzle');
}

/** Open (or create) the SQLite database with WAL + foreign keys, and migrate. */
export function openDb(dbPath: string): OpenedDb {
  if (dbPath !== ':memory:') mkdirSync(dirname(resolve(dbPath)), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: migrationsFolder() });
  return { db, sqlite, close: () => sqlite.close() };
}
