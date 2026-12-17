import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  const pool = mysql.createPool({ uri: url, connectionLimit: 10, waitForConnections: true, timezone: "Z", charset: "utf8mb4" });
  // Dates go to and from the driver as UTC ("Z" above). The session must use UTC too, or times the database
  // fills in itself (DEFAULT now()) come out shifted when the server isn't set to UTC.
  pool.pool.on("connection", (conn) => {
    conn.query("SET time_zone = '+00:00'", () => undefined);
  });
  const db = drizzle(pool, { schema, mode: "default" });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>["db"];
