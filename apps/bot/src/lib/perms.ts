import type { Guild, GuildMember } from "discord.js";

/**
 * Whether `moderator` may act on `target`: not themselves, not the owner,
 * and both the moderator and the bot must sit above the target's highest role.
 * Returns an error message, or null when the action is allowed.
 */
export function checkHierarchy(guild: Guild, moderator: GuildMember, target: GuildMember): string | null {
  if (target.id === moderator.id) return "You can't do that to yourself.";
  if (target.id === guild.ownerId) return "You can't moderate the server owner.";
  const me = guild.members.me;
  if (!me) return "I couldn't check my own roles. Try again in a moment.";
  if (target.id === me.id) return "I can't moderate myself.";
  if (moderator.id !== guild.ownerId && moderator.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return `Your highest role must be above ${target.toString()}'s highest role.`;
  }
  if (me.roles.highest.comparePositionTo(target.roles.highest) <= 0) {
    return `My role must be above ${target.toString()}'s highest role. Move the bot's role higher in Server Settings → Roles.`;
  }
  return null;
}
