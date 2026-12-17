import { DiscordAPIError, Events, RESTJSONErrorCodes, type Client } from "discord.js";
import {
  cancellingGiveaways,
  dueGiveaways,
  getTicketByChannel,
  markPanelSynced,
  panelsToSync,
  setTicketStatus,
  unpostedGiveaways,
} from "@arabyte/core";
import type { BotContext } from "../context";
import { textChannel } from "../lib/channels";
import { endGiveaway, postGiveaway, showCancelled } from "../lib/giveaways";
import { log } from "../lib/logger";
import { panelMessage } from "../lib/tickets";

const TICK_MS = 10_000;
/** Panels that couldn't be posted wait this long before the next try, so a bad channel doesn't spam the log. */
const RETRY_MS = 5 * 60_000;

/**
 * Does the work the dashboard asks for and anything that runs on a timer:
 * posts and edits ticket panels, posts giveaways created in the dashboard, ends giveaways on time, and shows cancellations.
 */
export function registerScheduler(client: Client, ctx: BotContext): void {
  const failedPanels = new Map<number, number>();
  let busy = false;

  async function syncPanels(guildIds: string[]) {
    for (const panel of await panelsToSync(ctx.db, guildIds)) {
      if ((failedPanels.get(panel.id) ?? 0) > Date.now()) continue;
      const guild = client.guilds.cache.get(panel.guildId);
      const channel = guild && (await textChannel(guild, panel.channelId));
      if (!channel) {
        log.warn(`Ticket panel #${panel.id}: can't post in channel ${panel.channelId}.`);
        failedPanels.set(panel.id, Date.now() + RETRY_MS);
        continue;
      }
      const payload = panelMessage(panel);
      let messageId = panel.messageId;
      if (messageId) {
        try {
          await channel.messages.edit(messageId, payload);
        } catch (err) {
          // Someone deleted the message: post a new one.
          if (err instanceof DiscordAPIError && err.code === RESTJSONErrorCodes.UnknownMessage) messageId = null;
          else throw err;
        }
      }
      if (!messageId) messageId = (await channel.send(payload)).id;
      await markPanelSynced(ctx.db, panel.id, messageId, panel.updatedAt);
      failedPanels.delete(panel.id);
    }
  }

  async function runGiveaways(guildIds: string[]) {
    for (const g of await unpostedGiveaways(ctx.db, guildIds)) {
      const guild = client.guilds.cache.get(g.guildId);
      if (guild) await postGiveaway(ctx, guild, g);
    }
    for (const g of await dueGiveaways(ctx.db, guildIds)) {
      const guild = client.guilds.cache.get(g.guildId);
      if (guild) await endGiveaway(ctx, guild, g);
    }
    for (const g of await cancellingGiveaways(ctx.db, guildIds)) {
      const guild = client.guilds.cache.get(g.guildId);
      if (guild) await showCancelled(ctx, guild, g);
    }
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const guildIds = [...client.guilds.cache.keys()];
      await syncPanels(guildIds).catch((err) => log.error("Ticket panel sync failed:", err));
      await runGiveaways(guildIds).catch((err) => log.error("Giveaway pass failed:", err));
    } finally {
      busy = false;
    }
  }

  client.once(Events.ClientReady, () => {
    void tick();
    setInterval(() => void tick(), TICK_MS);
  });

  // A ticket channel deleted by hand closes its ticket for good.
  client.on(Events.ChannelDelete, async (channel) => {
    if (channel.isDMBased()) return;
    try {
      const ticket = await getTicketByChannel(ctx.db, channel.id);
      if (ticket && ticket.status !== "deleted") await setTicketStatus(ctx.db, ticket.id, "deleted");
    } catch (err) {
      log.warn("Couldn't update a deleted ticket channel:", (err as Error).message);
    }
  });
}
