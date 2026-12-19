import { EmbedBuilder, Events, type Client, type Message, type PartialMessage } from "discord.js";
import { MESSAGE_XP_COOLDOWN_MS, messageXp } from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { log } from "../lib/logger";
import { postLog } from "../lib/modlog";
import { grantXp } from "../lib/xp";

/** guildId:userId → last time a message earned XP. */
const lastXp = new Map<string, number>();

function clip(text: string, max = 1000): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function registerMessages(client: Client, ctx: BotContext): void {
  // ── XP from chatting ──
  client.on(Events.MessageCreate, async (message) => {
    if (!message.inGuild() || message.author.bot || message.webhookId || message.system) return;
    try {
      const settings = await ctx.settings.get(message.guildId);
      if (!settings.levelingEnabled) return;
      const parentId = message.channel.isThread() ? message.channel.parentId : null;
      if (settings.noXpChannelIds.includes(message.channelId) || (parentId && settings.noXpChannelIds.includes(parentId))) return;

      const key = `${message.guildId}:${message.author.id}`;
      const now = Date.now();
      if (now - (lastXp.get(key) ?? 0) < MESSAGE_XP_COOLDOWN_MS) return;
      lastXp.set(key, now);

      const member = message.member ?? (await message.guild.members.fetch(message.author.id));
      await grantXp(ctx, member, "chat", messageXp(), { message: true }, message.channel);
    } catch (err) {
      log.error("XP on message failed:", err);
    }
  });

  // Forget old cooldowns so the map doesn't grow forever.
  setInterval(() => {
    const cutoff = Date.now() - MESSAGE_XP_COOLDOWN_MS;
    for (const [key, at] of lastXp) if (at < cutoff) lastXp.delete(key);
  }, 10 * 60_000).unref();

  // ── Logs ──
  client.on(Events.MessageDelete, async (message: Message | PartialMessage) => {
    if (!message.guild || message.author?.bot) return;
    const embed = new EmbedBuilder()
      .setColor(colors.danger)
      .setAuthor({ name: "Message deleted", iconURL: message.author?.displayAvatarURL() })
      .setDescription(
        `${message.author ? `${message.author} in ` : "In "}${message.channel}\n` +
          (message.content ? clip(message.content) : "*The message wasn't in my cache, so I can't show what it said.*"),
      )
      .setTimestamp();
    if (message.attachments?.size) embed.addFields({ name: "Attachments", value: `${message.attachments.size}` });
    await postLog(ctx, message.guild, embed);
  });

  client.on(Events.MessageUpdate, async (before, after) => {
    if (!after.guild || after.author?.bot) return;
    if (before.partial || before.content === after.content || !after.content) return;
    const embed = new EmbedBuilder()
      .setColor(colors.warn)
      .setAuthor({ name: "Message edited", iconURL: after.author?.displayAvatarURL() })
      .setDescription(`${after.author} in ${after.channel} · [jump](${after.url})`)
      .addFields(
        { name: "Before", value: clip(before.content || "*empty*") },
        { name: "After", value: clip(after.content) },
      )
      .setTimestamp();
    await postLog(ctx, after.guild, embed);
  });
}
