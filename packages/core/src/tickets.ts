import { and, count, desc, eq, inArray, isNull, max, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { ticketPanels, tickets, type TicketPanelRow, type TicketRow, type TicketStatus } from "./schema";
import { isDuplicate } from "./util";

export const DEFAULT_TICKET_OPEN_MESSAGE =
  "Thanks for reaching out, {user}! Tell us what you need and a staff member will be with you soon.";

// ── Panels ──

export interface PanelInput {
  channelId: string;
  title: string;
  description: string | null;
  buttonLabel: string;
  categoryId: string | null;
  staffRoleIds: string[];
  openMessage: string | null;
}

export async function listPanels(db: Db, guildId: string): Promise<TicketPanelRow[]> {
  return db.select().from(ticketPanels).where(eq(ticketPanels.guildId, guildId)).orderBy(ticketPanels.id);
}

export async function getPanel(db: Db, guildId: string, id: number): Promise<TicketPanelRow | null> {
  const [row] = await db
    .select()
    .from(ticketPanels)
    .where(and(eq(ticketPanels.guildId, guildId), eq(ticketPanels.id, id)))
    .limit(1);
  return row ?? null;
}

export async function createPanel(db: Db, guildId: string, input: PanelInput): Promise<void> {
  await db.insert(ticketPanels).values({ guildId, ...input });
}

/** Saves changes; the bot edits (or, if the channel changed, reposts) the message on its next pass. */
export async function updatePanel(db: Db, guildId: string, id: number, input: PanelInput): Promise<void> {
  const current = await getPanel(db, guildId, id);
  if (!current) return;
  const moved = current.channelId !== input.channelId;
  await db
    .update(ticketPanels)
    .set({ ...input, updatedAt: new Date(), ...(moved ? { messageId: null, syncedAt: null } : {}) })
    .where(and(eq(ticketPanels.guildId, guildId), eq(ticketPanels.id, id)));
}

export async function deletePanel(db: Db, guildId: string, id: number): Promise<TicketPanelRow | null> {
  const current = await getPanel(db, guildId, id);
  if (!current) return null;
  await db.delete(ticketPanels).where(and(eq(ticketPanels.guildId, guildId), eq(ticketPanels.id, id)));
  return current;
}

/** Asks the bot to post the panel again (for example after someone deleted the message). */
export async function repostPanel(db: Db, guildId: string, id: number): Promise<void> {
  await db
    .update(ticketPanels)
    .set({ messageId: null, syncedAt: null })
    .where(and(eq(ticketPanels.guildId, guildId), eq(ticketPanels.id, id)));
}

/** Panels whose message is missing or out of date, in the given servers. */
export async function panelsToSync(db: Db, guildIds: string[]): Promise<TicketPanelRow[]> {
  if (guildIds.length === 0) return [];
  return db
    .select()
    .from(ticketPanels)
    .where(
      and(
        inArray(ticketPanels.guildId, guildIds),
        or(isNull(ticketPanels.messageId), isNull(ticketPanels.syncedAt), sql`${ticketPanels.updatedAt} > ${ticketPanels.syncedAt}`),
      ),
    )
    .limit(25);
}

/** Records that the message now shows the panel as of `version` (the panel's updatedAt when the bot read it). */
export async function markPanelSynced(db: Db, id: number, messageId: string, version: Date): Promise<void> {
  await db.update(ticketPanels).set({ messageId, syncedAt: version }).where(eq(ticketPanels.id, id));
}

// ── Tickets ──

/** Reserves the server's next ticket number. The channel ID is filled in once the channel exists. */
export async function reserveTicket(db: Db, guildId: string, ownerId: string, panelId: number | null): Promise<TicketRow> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const [top] = await db.select({ n: max(tickets.number) }).from(tickets).where(eq(tickets.guildId, guildId));
    const number = (top?.n ?? 0) + 1;
    try {
      await db.insert(tickets).values({ guildId, number, ownerId, panelId });
      const [row] = await db
        .select()
        .from(tickets)
        .where(and(eq(tickets.guildId, guildId), eq(tickets.number, number)))
        .limit(1);
      return row!;
    } catch (err) {
      if (isDuplicate(err)) continue;
      throw err;
    }
  }
  throw new Error("Could not allocate a ticket number");
}

export async function attachTicketChannel(db: Db, ticketId: number, channelId: string): Promise<void> {
  await db.update(tickets).set({ channelId }).where(eq(tickets.id, ticketId));
}

/** Drops a reservation whose channel couldn't be created. */
export async function discardTicket(db: Db, ticketId: number): Promise<void> {
  await db.delete(tickets).where(and(eq(tickets.id, ticketId), isNull(tickets.channelId)));
}

export async function getTicketByChannel(db: Db, channelId: string): Promise<TicketRow | null> {
  const [row] = await db.select().from(tickets).where(eq(tickets.channelId, channelId)).limit(1);
  return row ?? null;
}

/** The member's tickets that still have a channel (open or closed but not deleted). */
export async function activeTicketsOf(db: Db, guildId: string, ownerId: string): Promise<TicketRow[]> {
  return db
    .select()
    .from(tickets)
    .where(and(eq(tickets.guildId, guildId), eq(tickets.ownerId, ownerId), eq(tickets.status, "open")));
}

export async function setTicketStatus(
  db: Db,
  ticketId: number,
  status: TicketStatus,
  by?: { userId: string; reason?: string | null },
): Promise<void> {
  await db
    .update(tickets)
    .set(
      status === "open"
        ? { status, closedAt: null, closedBy: null, closeReason: null }
        : status === "closed"
          ? { status, closedAt: new Date(), closedBy: by?.userId ?? null, closeReason: by?.reason?.slice(0, 512) ?? null }
          : { status },
    )
    .where(eq(tickets.id, ticketId));
}

export async function claimTicket(db: Db, ticketId: number, userId: string): Promise<void> {
  await db.update(tickets).set({ claimedBy: userId }).where(eq(tickets.id, ticketId));
}

export async function listTickets(db: Db, guildId: string, limit = 25): Promise<TicketRow[]> {
  return db.select().from(tickets).where(eq(tickets.guildId, guildId)).orderBy(desc(tickets.number)).limit(limit);
}

export async function countTickets(db: Db, guildId: string): Promise<{ open: number; total: number }> {
  const rows = await db
    .select({ status: tickets.status, n: count() })
    .from(tickets)
    .where(eq(tickets.guildId, guildId))
    .groupBy(tickets.status);
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  return { open: rows.find((r) => r.status === "open")?.n ?? 0, total };
}
