import { and, asc, count, desc, eq, gt, lte, sql } from "drizzle-orm";
import type { Db } from "./db";
import { levelFromXp } from "./levels";
import { levelRewards, memberLevels, type LevelRewardRow, type MemberLevelRow } from "./schema";

export interface XpResult {
  xp: number;
  oldLevel: number;
  newLevel: number;
}

/** Adds XP to a member (creating their row if needed) and stores their new level. */
export async function addXp(
  db: Db,
  guildId: string,
  userId: string,
  amount: number,
  opts: { message?: boolean; voiceMinutes?: number } = {},
): Promise<XpResult> {
  const gain = Math.max(0, Math.round(amount));
  const messageInc = opts.message ? 1 : 0;
  const voiceInc = Math.max(0, Math.floor(opts.voiceMinutes ?? 0));
  const now = new Date();

  await db
    .insert(memberLevels)
    .values({
      guildId,
      userId,
      xp: gain,
      messages: messageInc,
      voiceMinutes: voiceInc,
      lastMessageXpAt: opts.message ? now : null,
    })
    .onDuplicateKeyUpdate({
      set: {
        xp: sql`${memberLevels.xp} + ${gain}`,
        messages: sql`${memberLevels.messages} + ${messageInc}`,
        voiceMinutes: sql`${memberLevels.voiceMinutes} + ${voiceInc}`,
        ...(opts.message ? { lastMessageXpAt: now } : {}),
      },
    });

  return syncLevel(db, guildId, userId);
}

/** Sets a member's total XP (admin command). */
export async function setXp(db: Db, guildId: string, userId: string, xp: number): Promise<XpResult> {
  const value = Math.max(0, Math.round(xp));
  await db
    .insert(memberLevels)
    .values({ guildId, userId, xp: value })
    .onDuplicateKeyUpdate({ set: { xp: value } });
  return syncLevel(db, guildId, userId);
}

async function syncLevel(db: Db, guildId: string, userId: string): Promise<XpResult> {
  const row = await getMember(db, guildId, userId);
  const xp = row?.xp ?? 0;
  const oldLevel = row?.level ?? 0;
  const newLevel = levelFromXp(xp);
  if (newLevel !== oldLevel) {
    await db
      .update(memberLevels)
      .set({ level: newLevel })
      .where(and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId)));
  }
  return { xp, oldLevel, newLevel };
}

export async function getMember(db: Db, guildId: string, userId: string): Promise<MemberLevelRow | undefined> {
  const [row] = await db
    .select()
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId)))
    .limit(1);
  return row;
}

/** 1-based rank of a member by XP (ties share the better rank). */
export async function getRankPosition(db: Db, guildId: string, xp: number): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(memberLevels)
    .where(and(eq(memberLevels.guildId, guildId), gt(memberLevels.xp, xp)));
  return (row?.n ?? 0) + 1;
}

export async function getLeaderboard(db: Db, guildId: string, limit = 10, offset = 0): Promise<MemberLevelRow[]> {
  return db
    .select()
    .from(memberLevels)
    .where(eq(memberLevels.guildId, guildId))
    .orderBy(desc(memberLevels.xp))
    .limit(limit)
    .offset(offset);
}

export async function countRankedMembers(db: Db, guildId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(memberLevels).where(eq(memberLevels.guildId, guildId));
  return row?.n ?? 0;
}

export async function resetMember(db: Db, guildId: string, userId: string): Promise<void> {
  await db.delete(memberLevels).where(and(eq(memberLevels.guildId, guildId), eq(memberLevels.userId, userId)));
}

// ── Role rewards ──

export async function listRewards(db: Db, guildId: string): Promise<LevelRewardRow[]> {
  return db.select().from(levelRewards).where(eq(levelRewards.guildId, guildId)).orderBy(asc(levelRewards.level));
}

/** Rewards a member should hold at `level`. With stacking off, only the highest reached tier counts. */
export async function rewardsUpTo(db: Db, guildId: string, level: number, stack: boolean): Promise<LevelRewardRow[]> {
  const rows = await db
    .select()
    .from(levelRewards)
    .where(and(eq(levelRewards.guildId, guildId), lte(levelRewards.level, level)))
    .orderBy(asc(levelRewards.level));
  if (stack || rows.length === 0) return rows;
  const top = rows[rows.length - 1]!.level;
  return rows.filter((r) => r.level === top);
}

export async function addReward(db: Db, guildId: string, level: number, roleId: string): Promise<void> {
  await db
    .insert(levelRewards)
    .values({ guildId, level, roleId })
    .onDuplicateKeyUpdate({ set: { roleId } });
}

export async function removeReward(db: Db, guildId: string, id: number): Promise<void> {
  await db.delete(levelRewards).where(and(eq(levelRewards.guildId, guildId), eq(levelRewards.id, id)));
}
