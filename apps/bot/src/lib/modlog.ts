import { EmbedBuilder, type Guild, type User } from "discord.js";
import type { ModCaseRow } from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "./brand";
import { textChannel } from "./channels";
import { formatDuration } from "./duration";

const TITLES: Record<ModCaseRow["type"], string> = {
  ban: "Ban",
  unban: "Unban",
  kick: "Kick",
  timeout: "Timeout",
  untimeout: "Timeout removed",
  warn: "Warning",
  purge: "Messages purged",
  lock: "Channel locked",
  unlock: "Channel unlocked",
};

const COLORS: Partial<Record<ModCaseRow["type"], number>> = {
  ban: colors.danger,
  kick: colors.danger,
  timeout: colors.warn,
  warn: colors.warn,
};

export function caseEmbed(c: ModCaseRow, target?: User | null): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(COLORS[c.type] ?? colors.accent)
    .setTitle(`Case #${c.caseNumber} · ${TITLES[c.type]}`)
    .setTimestamp(c.createdAt);
  if (c.userId) embed.addFields({ name: "Member", value: target ? `${target} (${target.tag})` : `<@${c.userId}>`, inline: true });
  if (c.channelId) embed.addFields({ name: "Channel", value: `<#${c.channelId}>`, inline: true });
  embed.addFields({ name: "Moderator", value: `<@${c.moderatorId}>`, inline: true });
  if (c.durationSeconds) embed.addFields({ name: "Duration", value: formatDuration(c.durationSeconds), inline: true });
  embed.addFields({ name: "Reason", value: c.reason || "No reason given" });
  if (target) embed.setThumbnail(target.displayAvatarURL({ size: 128 }));
  return embed;
}

/** Posts a case to the server's mod-log channel, if one is set. */
export async function postCase(ctx: BotContext, guild: Guild, c: ModCaseRow, target?: User | null): Promise<void> {
  const settings = await ctx.settings.get(guild.id);
  const channel = await textChannel(guild, settings.modLogChannelId);
  if (!channel) return;
  await channel.send({ embeds: [caseEmbed(c, target)], allowedMentions: { parse: [] } }).catch(() => undefined);
}

/** Posts an event to the server's general log channel, if one is set. */
export async function postLog(ctx: BotContext, guild: Guild, embed: EmbedBuilder): Promise<void> {
  const settings = await ctx.settings.get(guild.id);
  const channel = await textChannel(guild, settings.logChannelId);
  if (!channel) return;
  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => undefined);
}
