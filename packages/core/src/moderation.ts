import { and, desc, eq, max } from "drizzle-orm";
import type { Db } from "./db";
import { isDuplicate } from "./util";
import { modCases, reactionRoles, type CaseType, type ModCaseRow, type ReactionRoleRow } from "./schema";


export interface NewCase {
  guildId: string;
  type: CaseType;
  moderatorId: string;
  userId?: string | null;
  channelId?: string | null;
  reason?: string | null;
  durationSeconds?: number | null;
}

/** Stores a moderation case with the server's next case number. */
export async function createCase(db: Db, input: NewCase): Promise<ModCaseRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [top] = await db
      .select({ n: max(modCases.caseNumber) })
      .from(modCases)
      .where(eq(modCases.guildId, input.guildId));
    const caseNumber = (top?.n ?? 0) + 1;
    try {
      await db.insert(modCases).values({
        guildId: input.guildId,
        caseNumber,
        type: input.type,
        moderatorId: input.moderatorId,
        userId: input.userId ?? null,
        channelId: input.channelId ?? null,
        reason: input.reason?.slice(0, 512) ?? null,
        durationSeconds: input.durationSeconds ?? null,
      });
      const [row] = await db
        .select()
        .from(modCases)
        .where(and(eq(modCases.guildId, input.guildId), eq(modCases.caseNumber, caseNumber)))
        .limit(1);
      return row!;
    } catch (err) {
      // Two moderators acted at the same moment and took the same number: try the next one.
      if (isDuplicate(err)) continue;
      throw err;
    }
  }
  throw new Error("Could not allocate a case number");
}

export async function listCases(db: Db, guildId: string, limit = 25): Promise<ModCaseRow[]> {
  return db.select().from(modCases).where(eq(modCases.guildId, guildId)).orderBy(desc(modCases.caseNumber)).limit(limit);
}

export async function activeWarnings(db: Db, guildId: string, userId: string): Promise<ModCaseRow[]> {
  return db
    .select()
    .from(modCases)
    .where(
      and(eq(modCases.guildId, guildId), eq(modCases.userId, userId), eq(modCases.type, "warn"), eq(modCases.active, true)),
    )
    .orderBy(desc(modCases.caseNumber));
}

export async function clearWarnings(db: Db, guildId: string, userId: string): Promise<void> {
  await db
    .update(modCases)
    .set({ active: false })
    .where(and(eq(modCases.guildId, guildId), eq(modCases.userId, userId), eq(modCases.type, "warn")));
}

// ── Reaction roles ──
//
// Many MySQL/MariaDB collations treat every emoji as the same character, so unicode emojis are
// stored as code points ("u:1f525") and custom emojis by their ID. Callers only see the real emoji.

export function encodeEmojiKey(key: string): string {
  if (/^\d{17,20}$/.test(key)) return key;
  return "u:" + [...key].map((ch) => ch.codePointAt(0)!.toString(16)).join("-");
}

export function decodeEmojiKey(stored: string): string {
  if (!stored.startsWith("u:")) return stored;
  return String.fromCodePoint(...stored.slice(2).split("-").map((h) => Number.parseInt(h, 16)));
}

const decoded = (row: ReactionRoleRow): ReactionRoleRow => ({ ...row, emoji: decodeEmojiKey(row.emoji) });

export async function listReactionRoles(db: Db, guildId: string): Promise<ReactionRoleRow[]> {
  const rows = await db.select().from(reactionRoles).where(eq(reactionRoles.guildId, guildId)).orderBy(desc(reactionRoles.id));
  return rows.map(decoded);
}

export async function findReactionRole(db: Db, messageId: string, emoji: string): Promise<ReactionRoleRow | undefined> {
  const [row] = await db
    .select()
    .from(reactionRoles)
    .where(and(eq(reactionRoles.messageId, messageId), eq(reactionRoles.emoji, encodeEmojiKey(emoji))))
    .limit(1);
  return row && decoded(row);
}

export async function addReactionRole(db: Db, row: Omit<ReactionRoleRow, "id">): Promise<void> {
  await db
    .insert(reactionRoles)
    .values({ ...row, emoji: encodeEmojiKey(row.emoji) })
    .onDuplicateKeyUpdate({ set: { roleId: row.roleId, channelId: row.channelId } });
}

export async function removeReactionRole(db: Db, guildId: string, id: number): Promise<ReactionRoleRow | undefined> {
  const [row] = await db
    .select()
    .from(reactionRoles)
    .where(and(eq(reactionRoles.guildId, guildId), eq(reactionRoles.id, id)))
    .limit(1);
  if (row) await db.delete(reactionRoles).where(eq(reactionRoles.id, id));
  return row && decoded(row);
}
