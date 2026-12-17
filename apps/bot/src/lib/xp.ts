import type { GuildMember, GuildTextBasedChannel } from "discord.js";
import { addXp, renderTemplate, rewardsUpTo, listRewards, type XpResult } from "@arabyte/core";
import type { BotContext } from "../context";
import { textChannel } from "./channels";
import { log } from "./logger";

/**
 * Gives a member XP and handles everything a level-up brings: role rewards and the announcement.
 * `fallbackChannel` is where the announcement goes when the server has no level-up channel set
 * (the channel they chatted in). Voice XP passes null, so it only announces in the set channel.
 */
export async function grantXp(
  ctx: BotContext,
  member: GuildMember,
  amount: number,
  source: { message?: boolean; voiceMinutes?: number },
  fallbackChannel: GuildTextBasedChannel | null,
): Promise<XpResult> {
  const settings = await ctx.settings.get(member.guild.id);
  const result = await addXp(ctx.db, member.guild.id, member.id, amount * settings.xpMultiplier, source);
  if (result.newLevel > result.oldLevel) {
    await syncRewardRoles(ctx, member, result.newLevel);
    const channel = (await textChannel(member.guild, settings.levelUpChannelId)) ?? fallbackChannel;
    if (channel) {
      const content = renderTemplate(settings.levelUpMessage, {
        user: member.toString(),
        username: member.displayName,
        server: member.guild.name,
        count: member.guild.memberCount,
        level: result.newLevel,
      });
      await channel.send({ content, allowedMentions: { users: [member.id] } }).catch(() => undefined);
    }
  } else if (result.newLevel < result.oldLevel) {
    await syncRewardRoles(ctx, member, result.newLevel);
  }
  return result;
}

/** Makes the member's reward roles match their level. */
export async function syncRewardRoles(ctx: BotContext, member: GuildMember, level: number): Promise<void> {
  const settings = await ctx.settings.get(member.guild.id);
  const [should, all] = await Promise.all([
    rewardsUpTo(ctx.db, member.guild.id, level, settings.stackRewards),
    listRewards(ctx.db, member.guild.id),
  ]);
  const keep = new Set(should.map((r) => r.roleId));
  const toAdd = [...keep].filter((id) => !member.roles.cache.has(id) && member.guild.roles.cache.has(id));
  const toRemove = all
    .map((r) => r.roleId)
    .filter((id) => !keep.has(id) && member.roles.cache.has(id));
  try {
    if (toAdd.length) await member.roles.add(toAdd, `Level ${level} reward`);
    if (toRemove.length) await member.roles.remove(toRemove, `Level ${level} reward changed`);
  } catch (err) {
    log.warn(`Could not update reward roles for ${member.user.tag} in ${member.guild.name}:`, (err as Error).message);
  }
}
