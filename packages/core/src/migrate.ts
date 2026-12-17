import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { createDb } from "./db";

/** Folder with the SQL migrations drizzle-kit generates. */
export const MIGRATIONS_FOLDER =
  process.env.MIGRATIONS_FOLDER ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");

export async function runMigrations(url = process.env.DATABASE_URL, folder = MIGRATIONS_FOLDER): Promise<void> {
  const { db, pool } = createDb(url);
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await pool.end();
  }
}
