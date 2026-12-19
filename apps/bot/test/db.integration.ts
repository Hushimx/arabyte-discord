/**
 * Runs the real database code against a throwaway MySQL/MariaDB database.
 *   TEST_DATABASE_URL=mysql://user:pass@localhost:3306/arabyte_test npx tsx --test test/db.integration.ts
 * The database is wiped first, so never point this at production.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { sql } from "drizzle-orm";
import {
  activeWarnings,
  addReactionRole,
  addReward,
  addXp,
  clearWarnings,
  createCase,
  createDb,
  findReactionRole,
  countRankedMembers,
  getLeaderboard,
  getMember,
  getRankPosition,
  resetMember,
  getSettings,
  listCases,
  removeReactionRole,
  rewardsUpTo,
  saveSettings,
  setXp,
  activeTicketsOf,
  attachTicketChannel,
  countEntries,
  countTickets,
  createGiveaway,
  createPanel,
  discardTicket,
  dueGiveaways,
  endGiveawayNow,
  enterGiveaway,
  entryUserIds,
  finishGiveaway,
  getTicketByChannel,
  leaveGiveaway,
  listPanels,
  markGiveawayPosted,
  markPanelSynced,
  panelsToSync,
  requestCancelGiveaway,
  reserveTicket,
  setTicketStatus,
  unpostedGiveaways,
  updatePanel,
} from "@arabyte/core";
import { runMigrations } from "@arabyte/core/migrate";

const url = process.env.TEST_DATABASE_URL;
const G = "100000000000000001";

describe("database", { skip: !url && "TEST_DATABASE_URL is not set" }, () => {
  let conn: ReturnType<typeof createDb>;

  before(async () => {
    const wipe = createDb(url);
    const [tables] = (await wipe.pool.query("SHOW TABLES")) as unknown as [Record<string, string>[]];
    for (const row of tables) await wipe.pool.query(`DROP TABLE IF EXISTS \`${Object.values(row)[0]}\``);
    await wipe.pool.end();
    await runMigrations(url);
    await runMigrations(url); // running twice is a no-op
    conn = createDb(url);
  });

  after(async () => {
    await conn?.pool.end();
  });

  it("returns defaults, then saves partial settings", async () => {
    const before = await getSettings(conn.db, G);
    assert.equal(before.welcomeEnabled, false);
    await saveSettings(conn.db, G, { welcomeEnabled: true, welcomeChannelId: "200000000000000001", noXpChannelIds: ["3", "4"] });
    await saveSettings(conn.db, G, { xpMultiplier: 1.5 });
    const s = await getSettings(conn.db, G);
    assert.equal(s.welcomeEnabled, true);
    assert.equal(s.welcomeChannelId, "200000000000000001");
    assert.deepEqual(s.noXpChannelIds, ["3", "4"]);
    assert.equal(s.xpMultiplier, 1.5);
  });

  it("keeps chat and voice XP, levels and ranks apart", async () => {
    let r = await addXp(conn.db, G, "u1", "chat", 60, { message: true });
    assert.deepEqual(r, { type: "chat", xp: 60, oldLevel: 0, newLevel: 0 });
    r = await addXp(conn.db, G, "u1", "chat", 50, { message: true });
    assert.deepEqual(r, { type: "chat", xp: 110, oldLevel: 0, newLevel: 1 });
    r = await addXp(conn.db, G, "u1", "voice", 10, { voiceMinutes: 1 });
    assert.deepEqual(r, { type: "voice", xp: 10, oldLevel: 0, newLevel: 0 });
    await addXp(conn.db, G, "u2", "chat", 500);
    await addXp(conn.db, G, "u2", "voice", 300, { voiceMinutes: 30 });
    await setXp(conn.db, G, "u3", "chat", 5);

    const chatBoard = await getLeaderboard(conn.db, G, "chat");
    assert.deepEqual(chatBoard.map((b) => b.userId), ["u2", "u1", "u3"]);
    assert.equal(chatBoard[1]!.messages, 2);
    assert.equal(chatBoard[1]!.voiceMinutes, 1);
    assert.equal(chatBoard[1]!.chatLevel, 1);
    assert.equal(chatBoard[1]!.voiceLevel, 0);
    // u3 has no voice XP, so it isn't on the voice board.
    assert.deepEqual((await getLeaderboard(conn.db, G, "voice")).map((b) => b.userId), ["u2", "u1"]);
    assert.equal(await countRankedMembers(conn.db, G, "voice"), 2);
    assert.equal(await getRankPosition(conn.db, G, "chat", 120), 2);
    assert.equal(await getRankPosition(conn.db, G, "voice", 10), 2);

    await resetMember(conn.db, G, "u2", "voice");
    const u2 = await getMember(conn.db, G, "u2");
    assert.deepEqual([u2!.chatXp, u2!.voiceXp, u2!.voiceLevel], [500, 0, 0]);
    const down = await setXp(conn.db, G, "u2", "chat", 0);
    assert.equal(down.newLevel, 0);
  });

  it("works out reward roles with and without stacking", async () => {
    await addReward(conn.db, G, "chat", 5, "r5");
    await addReward(conn.db, G, "chat", 10, "r10");
    await addReward(conn.db, G, "chat", 20, "r20");
    await addReward(conn.db, G, "voice", 3, "v3");
    assert.deepEqual((await rewardsUpTo(conn.db, G, "chat", 12, true)).map((r) => r.roleId), ["r5", "r10"]);
    assert.deepEqual((await rewardsUpTo(conn.db, G, "chat", 12, false)).map((r) => r.roleId), ["r10"]);
    assert.deepEqual(await rewardsUpTo(conn.db, G, "chat", 2, false), []);
    assert.deepEqual((await rewardsUpTo(conn.db, G, "voice", 12, true)).map((r) => r.roleId), ["v3"]);
  });

  it("numbers cases per server, even when created at the same time", async () => {
    const made = await Promise.all(
      Array.from({ length: 6 }, (_, i) => createCase(conn.db, { guildId: G, type: "warn", moderatorId: "m", userId: "u1", reason: `w${i}` })),
    );
    assert.deepEqual(made.map((c) => c.caseNumber).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6]);
    const other = await createCase(conn.db, { guildId: "999", type: "ban", moderatorId: "m", userId: "x" });
    assert.equal(other.caseNumber, 1);
    assert.equal((await activeWarnings(conn.db, G, "u1")).length, 6);
    await clearWarnings(conn.db, G, "u1");
    assert.equal((await activeWarnings(conn.db, G, "u1")).length, 0);
    assert.equal((await listCases(conn.db, G)).length, 6);
  });

  it("stores reaction roles", async () => {
    await addReactionRole(conn.db, { guildId: G, channelId: "c", messageId: "m1", emoji: "🔥", roleId: "r1" });
    await addReactionRole(conn.db, { guildId: G, channelId: "c", messageId: "m1", emoji: "🔥", roleId: "r2" }); // replaces
    await addReactionRole(conn.db, { guildId: G, channelId: "c", messageId: "m1", emoji: "👨‍💻", roleId: "r3" }); // ZWJ sequence
    await addReactionRole(conn.db, { guildId: G, channelId: "c", messageId: "m1", emoji: "123456789012345678", roleId: "r4" });
    const row = await findReactionRole(conn.db, "m1", "🔥");
    assert.equal(row?.roleId, "r2");
    assert.equal(row?.emoji, "🔥");
    assert.equal(await findReactionRole(conn.db, "m1", "🎮"), undefined);
    assert.equal((await findReactionRole(conn.db, "m1", "👨‍💻"))?.roleId, "r3");
    assert.equal((await findReactionRole(conn.db, "m1", "123456789012345678"))?.roleId, "r4");
    await removeReactionRole(conn.db, G, row!.id);
    assert.equal(await findReactionRole(conn.db, "m1", "🔥"), undefined);
    const [check] = (await conn.db.execute(sql`select count(*) as n from reaction_roles`)) as unknown as [{ n: number }[]];
    assert.equal(Number(check[0]!.n), 2);
  });

  it("saves protection and ticket settings with their defaults", async () => {
    const before = await getSettings(conn.db, "200000000000000002");
    assert.equal(before.antiRaidEnabled, false);
    assert.equal(before.raidAction, "kick");
    assert.equal(before.nukeAction, "strip");
    assert.equal(before.ticketMaxOpen, 1);
    await saveSettings(conn.db, "200000000000000002", { antiNukeEnabled: true, nukeAction: "ban", trustedRoleIds: ["r1"], minAccountAgeDays: 7 });
    const after = await getSettings(conn.db, "200000000000000002");
    assert.equal(after.antiNukeEnabled, true);
    assert.equal(after.nukeAction, "ban");
    assert.deepEqual(after.trustedRoleIds, ["r1"]);
    assert.equal(after.minAccountAgeDays, 7);
  });

  it("syncs ticket panels: new, edited, and edited again right after a sync", async () => {
    const input = { channelId: "c1", title: "Support", description: null, buttonLabel: "Open", categoryId: null, staffRoleIds: ["s1"], openMessage: null };
    await createPanel(conn.db, G, input);
    let [panel] = await panelsToSync(conn.db, [G]);
    assert.ok(panel && panel.messageId === null);
    await markPanelSynced(conn.db, panel.id, "m-panel", panel.updatedAt);
    assert.equal((await panelsToSync(conn.db, [G])).length, 0);
    await updatePanel(conn.db, G, panel.id, { ...input, title: "Help desk" });
    [panel] = await panelsToSync(conn.db, [G]);
    assert.equal(panel?.title, "Help desk");
    assert.equal(panel?.messageId, "m-panel"); // same channel: edit, don't repost
    await markPanelSynced(conn.db, panel!.id, "m-panel", panel!.updatedAt);
    await updatePanel(conn.db, G, panel!.id, { ...input, title: "Help" }); // within the same second
    assert.equal((await panelsToSync(conn.db, [G])).length, 1);
    await updatePanel(conn.db, G, panel!.id, { ...input, channelId: "c2" }); // moved: repost
    [panel] = await panelsToSync(conn.db, [G]);
    assert.equal(panel?.messageId, null);
    assert.equal((await listPanels(conn.db, G)).length, 1);
    assert.equal((await panelsToSync(conn.db, ["999"])).length, 0);
  });

  it("numbers tickets and tracks their status", async () => {
    const [a, b] = await Promise.all([reserveTicket(conn.db, G, "u1", null), reserveTicket(conn.db, G, "u2", null)]);
    assert.deepEqual([a.number, b.number].sort(), [1, 2]);
    await attachTicketChannel(conn.db, a.id, "chan-a");
    await discardTicket(conn.db, b.id); // its channel never got made
    assert.equal((await getTicketByChannel(conn.db, "chan-a"))?.ownerId, "u1");
    assert.equal((await activeTicketsOf(conn.db, G, "u1")).length, 1);
    await setTicketStatus(conn.db, a.id, "closed", { userId: "mod", reason: "done" });
    const closed = await getTicketByChannel(conn.db, "chan-a");
    assert.equal(closed?.status, "closed");
    assert.equal(closed?.closeReason, "done");
    assert.equal((await activeTicketsOf(conn.db, G, "u1")).length, 0);
    await setTicketStatus(conn.db, a.id, "open");
    assert.equal((await getTicketByChannel(conn.db, "chan-a"))?.closedBy, null);
    const c = await reserveTicket(conn.db, G, "u3", null);
    assert.equal(c.number, 2); // the discarded number is reused
    assert.deepEqual(await countTickets(conn.db, G), { open: 2, total: 2 });
  });

  it("runs a giveaway from start to finish", async () => {
    const g = await createGiveaway(conn.db, {
      guildId: G, channelId: "c", hostId: "host", prize: "Nitro", winnerCount: 2, endsAt: new Date(Date.now() + 60_000),
    });
    assert.equal(g.status, "running");
    assert.equal((await unpostedGiveaways(conn.db, [G])).length, 1);
    await markGiveawayPosted(conn.db, g.id, "msg");
    assert.equal((await unpostedGiveaways(conn.db, [G])).length, 0);

    assert.equal(await enterGiveaway(conn.db, g.id, "u1"), true);
    assert.equal(await enterGiveaway(conn.db, g.id, "u1"), false); // already in
    await Promise.all(["u2", "u3", "u4"].map((u) => enterGiveaway(conn.db, g.id, u)));
    await leaveGiveaway(conn.db, g.id, "u4");
    assert.equal((await countEntries(conn.db, [g.id])).get(g.id), 3);
    assert.deepEqual((await entryUserIds(conn.db, g.id)).sort(), ["u1", "u2", "u3"]);

    assert.equal((await dueGiveaways(conn.db, [G])).length, 0);
    assert.equal(await endGiveawayNow(conn.db, G, g.id), true);
    assert.equal((await dueGiveaways(conn.db, [G], new Date(Date.now() + 1000))).length, 1);
    assert.equal(await finishGiveaway(conn.db, g.id, ["u2"]), true);
    assert.equal(await finishGiveaway(conn.db, g.id, ["u3"]), false); // can't end twice
    assert.equal(await requestCancelGiveaway(conn.db, G, g.id), false); // already ended

    const unposted = await createGiveaway(conn.db, { guildId: G, channelId: "c", hostId: "h", prize: "X", winnerCount: 1, endsAt: new Date() });
    assert.equal(await requestCancelGiveaway(conn.db, G, unposted.id), true);
    assert.equal((await unpostedGiveaways(conn.db, [G])).length, 0);
  });
});
