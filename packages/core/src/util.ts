/** True when a write failed on a UNIQUE index (drizzle wraps the driver error in `cause`). */
export function isDuplicate(err: unknown): boolean {
  for (let e = err as { code?: string; errno?: number; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
    if (e.code === "ER_DUP_ENTRY" || e.errno === 1062) return true;
  }
  return false;
}
