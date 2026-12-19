import { randomInt } from "node:crypto";
import { and, count, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import type { Db } from "./db";
import { giveawayEntries, giveaways, type GiveawayRow, type GiveawayStatus } from "./schema";
import { isDuplicate } from "./util";

export const MAX_GIVEAWAY_WINNERS = 20;
export const MIN_GIVEAWAY_SECONDS = 30;
export const MAX_GIVEAWAY_SECONDS = 60 * 86_400;

export interface NewGiveaway {
  guildId: string;
  channelId: string;
  hostId: string;
  prize: string;
  description?: string | null;
  winnerCount: number;
  requiredRoleId?: string | null;
  /** Minimum chat level. */
  minLevel?: number | null;
  /** Minimum voice level. */
  minVoiceLevel?: number | null;
  endsAt: Date;
}

/** Saves a giveaway. The bot posts its message on its next pass (within a few seconds). */
export async function createGiveaway(db: Db, input: NewGiveaway): Promise<GiveawayRow> {
  const [result] = await db.insert(giveaways).values({
    ...input,
    prize: input.prize.slice(0, 200),
    description: input.description?.slice(0, 1000) || null,
    requiredRoleId: input.requiredRoleId ?? null,
    minLevel: input.minLevel ?? null,
    minVoiceLevel: input.minVoiceLevel ?? null,
  });
  return (await getGiveaway(db, input.guildId, result.insertId))!;
}

export async function getGiveaway(db: Db, guildId: string, id: number): Promise<GiveawayRow | null> {
  const [row] = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.id, id)))
    .limit(1);
  return row ?? null;
}

export async function getGiveawayById(db: Db, id: number): Promise<GiveawayRow | null> {
  const [row] = await db.select().from(giveaways).where(eq(giveaways.id, id)).limit(1);
  return row ?? null;
}

export async function findGiveawayByMessage(db: Db, guildId: string, messageId: string): Promise<GiveawayRow | null> {
  const [row] = await db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.messageId, messageId)))
    .limit(1);
  return row ?? null;
}

export async function listGiveaways(db: Db, guildId: string, statuses: GiveawayStatus[], limit = 25): Promise<GiveawayRow[]> {
  return db
    .select()
    .from(giveaways)
    .where(and(eq(giveaways.guildId, guildId), inArray(giveaways.status, statuses)))
    .orderBy(desc(giveaways.id))
    .limit(limit);
}

/** Adds an entry. Returns false when the member had already entered. */
export async function enterGiveaway(db: Db, giveawayId: number, userId: string): Promise<boolean> {
  try {
    await db.insert(giveawayEntries).values({ giveawayId, userId });
    return true;
  } catch (err) {
    if (isDuplicate(err)) return false;
    throw err;
  }
}

export async function leaveGiveaway(db: Db, giveawayId: number, userId: string): Promise<void> {
  await db.delete(giveawayEntries).where(and(eq(giveawayEntries.giveawayId, giveawayId), eq(giveawayEntries.userId, userId)));
}

export async function countEntries(db: Db, giveawayIds: number[]): Promise<Map<number, number>> {
  if (giveawayIds.length === 0) return new Map();
  const rows = await db
    .select({ id: giveawayEntries.giveawayId, n: count() })
    .from(giveawayEntries)
    .where(inArray(giveawayEntries.giveawayId, giveawayIds))
    .groupBy(giveawayEntries.giveawayId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

export async function entryUserIds(db: Db, giveawayId: number): Promise<string[]> {
  const rows = await db.select({ userId: giveawayEntries.userId }).from(giveawayEntries).where(eq(giveawayEntries.giveawayId, giveawayId));
  return rows.map((r) => r.userId);
}

/** Running giveaways that still need their message posted. */
export async function unpostedGiveaways(db: Db, guildIds: string[]): Promise<GiveawayRow[]> {
  if (guildIds.length === 0) return [];
  return db
    .select()
    .from(giveaways)
    .where(and(inArray(giveaways.guildId, guildIds), eq(giveaways.status, "running"), isNull(giveaways.messageId)))
    .limit(25);
}

/** Posted giveaways whose time is up. */
export async function dueGiveaways(db: Db, guildIds: string[], now = new Date()): Promise<GiveawayRow[]> {
  if (guildIds.length === 0) return [];
  return db
    .select()
    .from(giveaways)
    .where(
      and(
        inArray(giveaways.guildId, guildIds),
        eq(giveaways.status, "running"),
        isNotNull(giveaways.messageId),
        lte(giveaways.endsAt, now),
      ),
    )
    .limit(25);
}

export async function cancellingGiveaways(db: Db, guildIds: string[]): Promise<GiveawayRow[]> {
  if (guildIds.length === 0) return [];
  return db
    .select()
    .from(giveaways)
    .where(and(inArray(giveaways.guildId, guildIds), eq(giveaways.status, "cancelling")))
    .limit(25);
}

export async function markGiveawayPosted(db: Db, id: number, messageId: string): Promise<void> {
  await db.update(giveaways).set({ messageId }).where(eq(giveaways.id, id));
}

/** Records the result. Only a running giveaway can finish, so two passes can't both end it. */
export async function finishGiveaway(db: Db, id: number, winnerIds: string[]): Promise<boolean> {
  const [result] = await db
    .update(giveaways)
    .set({ status: "ended", winnerIds, endsAt: new Date() })
    .where(and(eq(giveaways.id, id), eq(giveaways.status, "running")));
  return result.affectedRows > 0;
}

export async function setGiveawayWinners(db: Db, id: number, winnerIds: string[]): Promise<void> {
  await db.update(giveaways).set({ winnerIds }).where(eq(giveaways.id, id));
}

/** Makes a running giveaway end on the bot's next pass. */
export async function endGiveawayNow(db: Db, guildId: string, id: number): Promise<boolean> {
  const [result] = await db
    .update(giveaways)
    .set({ endsAt: new Date() })
    .where(and(eq(giveaways.guildId, guildId), eq(giveaways.id, id), eq(giveaways.status, "running")));
  return result.affectedRows > 0;
}

/**
 * Cancels a running giveaway. One that was never posted is cancelled straight away;
 * otherwise it's marked "cancelling" and the bot updates the message.
 */
export async function requestCancelGiveaway(db: Db, guildId: string, id: number): Promise<boolean> {
  const row = await getGiveaway(db, guildId, id);
  if (!row || row.status !== "running") return false;
  await db
    .update(giveaways)
    .set({ status: row.messageId ? "cancelling" : "cancelled" })
    .where(and(eq(giveaways.id, id), eq(giveaways.status, "running")));
  return true;
}

export async function setGiveawayStatus(db: Db, id: number, status: GiveawayStatus): Promise<void> {
  await db.update(giveaways).set({ status }).where(eq(giveaways.id, id));
}

/** A fair shuffle (Fisher–Yates with a cryptographic random source). Returns a new array. */
export function shuffle<T>(items: readonly T[], random: (max: number) => number = randomInt): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Picks up to `n` winners in random order, skipping anyone `isEligible` rejects
 * (for example people who left the server). Checks candidates one by one, so it stays cheap with many entries.
 */
export async function pickWinners(
  entries: readonly string[],
  n: number,
  isEligible: (userId: string) => Promise<boolean> | boolean,
  random?: (max: number) => number,
): Promise<string[]> {
  const winners: string[] = [];
  for (const userId of shuffle(entries, random)) {
    if (winners.length >= n) break;
    if (await isEligible(userId)) winners.push(userId);
  }
  return winners;
}
