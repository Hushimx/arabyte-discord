import type { GuildMember, GuildTextBasedChannel } from "discord.js";
import { addXp, getMember, levelOf, listRewards, renderTemplate, rewardsUpTo, type LevelType, type XpResult } from "@arabyte/core";
import type { BotContext } from "../context";
import { textChannel } from "./channels";
import { log } from "./logger";

/**
 * Gives a member chat or voice XP and handles what a level-up brings: role rewards and the announcement.
 * Chat level-ups go to the level-up channel, or `fallbackChannel` (where they chatted) when none is set.
 * Voice level-ups go to the voice level-up channel, or the chat level-up channel; they have no fallback.
 */
export async function grantXp(
  ctx: BotContext,
  member: GuildMember,
  type: LevelType,
  amount: number,
  source: { message?: boolean; voiceMinutes?: number },
  fallbackChannel: GuildTextBasedChannel | null,
): Promise<XpResult> {
  const settings = await ctx.settings.get(member.guild.id);
  const result = await addXp(ctx.db, member.guild.id, member.id, type, amount * settings.xpMultiplier, source);
  if (result.newLevel !== result.oldLevel) await syncRewardRoles(ctx, member);
  if (result.newLevel > result.oldLevel) {
    const channel =
      type === "chat"
        ? ((await textChannel(member.guild, settings.levelUpChannelId)) ?? fallbackChannel)
        : await textChannel(member.guild, settings.voiceLevelUpChannelId ?? settings.levelUpChannelId);
    if (channel) {
      const content = renderTemplate(type === "chat" ? settings.levelUpMessage : settings.voiceLevelUpMessage, {
        user: member.toString(),
        username: member.displayName,
        server: member.guild.name,
        count: member.guild.memberCount,
        level: result.newLevel,
      });
      await channel.send({ content, allowedMentions: { users: [member.id] } }).catch(() => undefined);
    }
  }
  return result;
}

/** Makes the member's reward roles match both their chat level and their voice level. */
export async function syncRewardRoles(ctx: BotContext, member: GuildMember): Promise<void> {
  const settings = await ctx.settings.get(member.guild.id);
  const row = await getMember(ctx.db, member.guild.id, member.id);
  const chat = levelOf(row, "chat").level;
  const voice = levelOf(row, "voice").level;
  const [chatRewards, voiceRewards, all] = await Promise.all([
    rewardsUpTo(ctx.db, member.guild.id, "chat", chat, settings.stackRewards),
    rewardsUpTo(ctx.db, member.guild.id, "voice", voice, settings.stackRewards),
    listRewards(ctx.db, member.guild.id),
  ]);
  // A role can be a reward for both kinds; earning it either way keeps it.
  const keep = new Set([...chatRewards, ...voiceRewards].map((r) => r.roleId));
  const toAdd = [...keep].filter((id) => !member.roles.cache.has(id) && member.guild.roles.cache.has(id));
  const toRemove = [...new Set(all.map((r) => r.roleId))].filter((id) => !keep.has(id) && member.roles.cache.has(id));
  try {
    if (toAdd.length) await member.roles.add(toAdd, `Level reward (chat ${chat}, voice ${voice})`);
    if (toRemove.length) await member.roles.remove(toRemove, `Level reward changed (chat ${chat}, voice ${voice})`);
  } catch (err) {
    log.warn(`Could not update reward roles for ${member.user.tag} in ${member.guild.name}:`, (err as Error).message);
  }
}
