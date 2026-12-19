import { and, asc, count, desc, eq, gt, lte, sql } from "drizzle-orm";
import type { Db } from "./db";
import { levelFromXp } from "./levels";
import { levelRewards, memberLevels, type LevelRewardRow, type LevelType, type MemberLevelRow } from "./schema";

export interface XpResult {
  type: LevelType;
  xp: number;
  oldLevel: number;
  newLevel: number;
}

/** The XP and level columns for each kind of level. */
const COLUMNS = {
  chat: { xp: memberLevels.chatXp, level: memberLevels.chatLevel, xpKey: "chatXp", levelKey: "chatLevel" },
  voice: { xp: memberLevels.voiceXp, level: memberLevels.voiceLevel, xpKey: "voiceXp", levelKey: "voiceLevel" },
} as const;

/** A member's XP and level of one kind, from their row (0 when they have none). */
export function levelOf(row: MemberLevelRow | undefined | null, type: LevelType): { xp: number; level: number } {
  if (!row) return { xp: 0, level: 0 };
  return type === "chat" ? { xp: row.chatXp, level: row.chatLevel } : { xp: row.voiceXp, level: row.voiceLevel };
}

/**
 * Adds XP of one kind to a member (creating their row if needed) and stores their new level.
 * `message` counts a message and starts the chat cooldown; `voiceMinutes` adds to their voice time.
 */
export async function addXp(
  db: Db,
  guildId: string,
  userId: string,
  type: LevelType,
  amount: number,
  opts: { message?: boolean; voiceMinutes?: number } = {},
): Promise<XpResult> {
  const gain = Math.max(0, Math.round(amount));
  const messageInc = opts.message ? 1 : 0;
  const voiceInc = Math.max(0, Math.floor(opts.voiceMinutes ?? 0));
  const now = new Date();
  const col = COLUMNS[type];

  await db
    .insert(memberLevels)
    .values({
      guildId,
      userId,
      [col.xpKey]: gain,
      messages: messageInc,
      voiceMinutes: voiceInc,
      lastMessageXpAt: opts.message ? now : null,
    })
    .onDuplicateKeyUpdate({
      set: {
        [col.xpKey]: sql`${col.xp} + ${gain}`,
        messages: sql`${memberLevels.messages} + ${messageInc}`,
        voiceMinutes: sql`${memberLevels.voiceMinutes} + ${voiceInc}`,
        ...(opts.message ? { lastMessageXpAt: now } : {}),
      },
    });

  return syncLevel(db, guildId, userId, type);
}

/** Sets a member's total XP of one kind (admin command). */
export async function setXp(db: Db, guildId: string, userId: string, type: LevelType, xp: number): Promise<XpResult> {
  const value = Math.max(0, Math.round(xp));
  const key = COLUMNS[type].xpKey;
  await db
    .insert(memberLevels)
    .values({ guildId, userId, [key]: value })
    .onDuplicateKeyUpdate({ set: { [key]: value } });
  return syncLevel(db, guildId, userId, type);
}

async function syncLevel(db: Db, guildId: string, userId: string, type: LevelType): Promise<XpResult> {
  const row = await getMember(db, guildId, userId);
  const { xp, level: oldLevel } = levelOf(row, type);
  const newLevel = levelFromXp(xp);
  if (newLevel !== oldLevel) {
    await db
      .update(memberLevels)
      .set({ [COLUMNS[type].levelKey]: newLevel })
      .where(and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId)));
  }
  return { type, xp, oldLevel, newLevel };
}

export async function getMember(db: Db, guildId: string, userId: string): Promise<MemberLevelRow | undefined> {
  const [row] = await db
    .select()
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId)))
    .limit(1);
  return row;
}

/** 1-based rank of a member by XP of one kind (ties share the better rank). */
export async function getRankPosition(db: Db, guildId: string, type: LevelType, xp: number): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), gt(COLUMNS[type].xp, xp)));
  return (row?.n ?? 0) + 1;
}

/** Members with XP of this kind, most first. */
export async function getLeaderboard(db: Db, guildId: string, type: LevelType, limit = 10, offset = 0): Promise<MemberLevelRow[]> {
  const xp = COLUMNS[type].xp;
  return db
    .select()
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), gt(xp, 0)))
    .orderBy(desc(xp))
    .limit(limit)
    .offset(offset);
}

/** How many members have earned XP of this kind. */
export async function countRankedMembers(db: Db, guildId: string, type: LevelType): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), gt(COLUMNS[type].xp, 0)));
  return row?.n ?? 0;
}

/** Resets one kind of level, or (without `type`) removes the member's whole record. */
export async function resetMember(db: Db, guildId: string, userId: string, type?: LevelType): Promise<void> {
  const where = and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId));
  if (!type) {
    await db.delete(memberLevels).where(where);
    return;
  }
  const col = COLUMNS[type];
  await db.update(memberLevels).set({ [col.xpKey]: 0, [col.levelKey]: 0 }).where(where);
}

// ── Role rewards ──

export async function listRewards(db: Db, guildId: string): Promise<LevelRewardRow[]> {
  return db
    .select()
    .from(levelRewards)
    .where(eq(levelRewards.guildId, guildId))
    .orderBy(asc(levelRewards.type), asc(levelRewards.level));
}

/** Rewards of one kind a member should hold at `level`. With stacking off, only the highest reached tier counts. */
export async function rewardsUpTo(db: Db, guildId: string, type: LevelType, level: number, stack: boolean): Promise<LevelRewardRow[]> {
  const rows = await db
    .select()
    .from(levelRewards)
    .where(and(eq(levelRewards.guildId, guildId), eq(levelRewards.type, type), lte(levelRewards.level, level)))
    .orderBy(asc(levelRewards.level));
  if (stack || rows.length === 0) return rows;
  const top = rows[rows.length - 1]!.level;
  return rows.filter((r) => r.level === top);
}

export async function addReward(db: Db, guildId: string, type: LevelType, level: number, roleId: string): Promise<void> {
  await db
    .insert(levelRewards)
    .values({ guildId, type, level, roleId })
    .onDuplicateKeyUpdate({ set: { roleId } });
}

export async function removeReward(db: Db, guildId: string, id: number): Promise<void> {
  await db.delete(levelRewards).where(and(eq(levelRewards.guildId, guildId), eq(levelRewards.id, id)));
}
