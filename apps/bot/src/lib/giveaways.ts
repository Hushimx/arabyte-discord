import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Client, type Guild, type GuildTextBasedChannel } from "discord.js";
import {
  countEntries,
  entryUserIds,
  finishGiveaway,
  getGiveawayById,
  getMember,
  markGiveawayPosted,
  pickWinners,
  setGiveawayStatus,
  setGiveawayWinners,
  type GiveawayRow,
} from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "./brand";
import { textChannel } from "./channels";
import { log } from "./logger";

const unix = (d: Date) => Math.floor(d.getTime() / 1000);
const mentions = (ids: string[]) => ids.map((id) => `<@${id}>`).join(", ");

export function giveawayMessage(g: GiveawayRow, entries: number) {
  const lines: string[] = [];
  if (g.description) lines.push(g.description, "");
  const live = g.status === "running";
  if (live) lines.push(`Ends <t:${unix(g.endsAt)}:R> (<t:${unix(g.endsAt)}:f>)`);
  else if (g.status === "ended") lines.push(`Ended <t:${unix(g.endsAt)}:R>`);
  else lines.push("This giveaway was cancelled.");
  lines.push(`Hosted by <@${g.hostId}>`);
  if (g.status === "ended") {
    const winners = g.winnerIds ?? [];
    lines.push(winners.length ? `**Winner${winners.length > 1 ? "s" : ""}:** ${mentions(winners)}` : "**No winner:** nobody eligible entered.");
  } else if (live) {
    lines.push(`**Winners:** ${g.winnerCount}`);
  }
  const reqs: string[] = [];
  if (g.requiredRoleId) reqs.push(`have the <@&${g.requiredRoleId}> role`);
  if (g.minLevel) reqs.push(`be chat level ${g.minLevel} or higher`);
  if (g.minVoiceLevel) reqs.push(`be voice level ${g.minVoiceLevel} or higher`);
  if (reqs.length && live) lines.push(`**To enter you must** ${reqs.join(" and ")}.`);

  const embed = new EmbedBuilder()
    .setColor(live ? colors.accent : colors.muted)
    .setTitle(`🎉 ${g.prize}`)
    .setDescription(lines.join("\n"))
    .setFooter({ text: `Giveaway #${g.id} · ${entries} ${entries === 1 ? "entry" : "entries"}` })
    .setTimestamp(g.endsAt);

  const button = live
    ? new ButtonBuilder().setCustomId(`gw:enter:${g.id}`).setStyle(ButtonStyle.Primary).setEmoji("🎉").setLabel(`Enter (${entries})`)
    : new ButtonBuilder()
        .setCustomId(`gw:done:${g.id}`)
        .setStyle(ButtonStyle.Secondary)
        .setLabel(g.status === "ended" ? `Ended · ${entries} ${entries === 1 ? "entry" : "entries"}` : "Cancelled")
        .setDisabled(true);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)], allowedMentions: { parse: [] } };
}

async function entryCount(ctx: BotContext, id: number): Promise<number> {
  return (await countEntries(ctx.db, [id])).get(id) ?? 0;
}

async function messageOf(guild: Guild, g: GiveawayRow) {
  if (!g.messageId) return null;
  const channel = await textChannel(guild, g.channelId);
  return channel?.messages.fetch(g.messageId).catch(() => null) ?? null;
}

// The scheduler and /giveaway start may both try to post the same giveaway.
const posting = new Set<number>();

/** Posts a saved giveaway's message. Returns the channel it went to, or null if it couldn't be posted. */
export async function postGiveaway(ctx: BotContext, guild: Guild, g: GiveawayRow): Promise<GuildTextBasedChannel | null> {
  if (posting.has(g.id)) return null;
  posting.add(g.id);
  try {
    const fresh = await getGiveawayById(ctx.db, g.id);
    if (!fresh || fresh.messageId || fresh.status !== "running") return null;
    const channel = await textChannel(guild, fresh.channelId);
    if (!channel) {
      log.warn(`Giveaway #${g.id}: can't post in channel ${fresh.channelId}; cancelling it.`);
      await setGiveawayStatus(ctx.db, g.id, "cancelled");
      return null;
    }
    const msg = await channel.send(giveawayMessage(fresh, 0));
    await markGiveawayPosted(ctx.db, g.id, msg.id);
    return channel;
  } finally {
    posting.delete(g.id);
  }
}

/** Checks that a member can still win: in the server, with the required role and level. */
export async function eligible(ctx: BotContext, guild: Guild, g: GiveawayRow, userId: string): Promise<boolean> {
  const member = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
  if (!member || member.user.bot) return false;
  if (g.requiredRoleId && !member.roles.cache.has(g.requiredRoleId)) return false;
  if (g.minLevel || g.minVoiceLevel) {
    const row = await getMember(ctx.db, guild.id, userId);
    if (g.minLevel && (row?.chatLevel ?? 0) < g.minLevel) return false;
    if (g.minVoiceLevel && (row?.voiceLevel ?? 0) < g.minVoiceLevel) return false;
  }
  return true;
}

/** Picks winners, updates the message and announces them. */
export async function endGiveaway(ctx: BotContext, guild: Guild, g: GiveawayRow): Promise<string[] | null> {
  const entries = await entryUserIds(ctx.db, g.id);
  const winners = await pickWinners(entries, g.winnerCount, (id) => eligible(ctx, guild, g, id));
  if (!(await finishGiveaway(ctx.db, g.id, winners))) return null; // already ended elsewhere
  const ended = (await getGiveawayById(ctx.db, g.id))!;
  const msg = await messageOf(guild, ended);
  await msg?.edit(giveawayMessage(ended, entries.length)).catch(() => undefined);
  const channel = await textChannel(guild, ended.channelId);
  const text = winners.length
    ? `🎉 Congratulations ${mentions(winners)}! You won **${ended.prize}**.`
    : `No one eligible entered **${ended.prize}**, so there's no winner.`;
  await channel
    ?.send({
      content: text,
      allowedMentions: { users: winners },
      ...(msg ? { reply: { messageReference: msg.id, failIfNotExists: false } } : {}),
    })
    .catch(() => undefined);
  return winners;
}

/** Draws new winners for an ended giveaway, leaving out the previous ones when possible. */
export async function rerollGiveaway(ctx: BotContext, guild: Guild, g: GiveawayRow, count: number): Promise<string[]> {
  const previous = new Set(g.winnerIds ?? []);
  const entries = await entryUserIds(ctx.db, g.id);
  const fresh = entries.filter((id) => !previous.has(id));
  const winners = await pickWinners(fresh.length ? fresh : entries, count, (id) => eligible(ctx, guild, g, id));
  if (winners.length === 0) return [];
  await setGiveawayWinners(ctx.db, g.id, winners);
  const updated = (await getGiveawayById(ctx.db, g.id))!;
  const msg = await messageOf(guild, updated);
  await msg?.edit(giveawayMessage(updated, entries.length)).catch(() => undefined);
  const channel = await textChannel(guild, g.channelId);
  await channel
    ?.send({
      content: `🎉 New winner${winners.length > 1 ? "s" : ""} for **${g.prize}**: ${mentions(winners)}! Congratulations!`,
      allowedMentions: { users: winners },
      ...(msg ? { reply: { messageReference: msg.id, failIfNotExists: false } } : {}),
    })
    .catch(() => undefined);
  return winners;
}

/** Shows a giveaway as cancelled. */
export async function showCancelled(ctx: BotContext, guild: Guild, g: GiveawayRow): Promise<void> {
  await setGiveawayStatus(ctx.db, g.id, "cancelled");
  const cancelled = (await getGiveawayById(ctx.db, g.id))!;
  const msg = await messageOf(guild, cancelled);
  await msg?.edit(giveawayMessage(cancelled, await entryCount(ctx, g.id))).catch(() => undefined);
}

// Entry counts on the button update at most every few seconds, so a rush of entries doesn't hit rate limits.
const pendingCounts = new Map<number, NodeJS.Timeout>();

export function refreshCountSoon(client: Client, ctx: BotContext, giveawayId: number): void {
  if (pendingCounts.has(giveawayId)) return;
  pendingCounts.set(
    giveawayId,
    setTimeout(async () => {
      pendingCounts.delete(giveawayId);
      try {
        const g = await getGiveawayById(ctx.db, giveawayId);
        const guild = g && client.guilds.cache.get(g.guildId);
        if (!g || !guild || g.status !== "running") return;
        const msg = await messageOf(guild, g);
        await msg?.edit(giveawayMessage(g, await entryCount(ctx, g.id)));
      } catch (err) {
        log.warn(`Couldn't update giveaway #${giveawayId}:`, (err as Error).message);
      }
    }, 4000),
  );
}
