import "server-only";
import { createDb, type Db } from "@arabyte/core";

// One pool per server process, kept across hot reloads in dev.
const g = globalThis as unknown as { __arabyteDb?: Db };

export function db(): Db {
  if (!g.__arabyteDb) g.__arabyteDb = createDb().db;
  return g.__arabyteDb;
}
