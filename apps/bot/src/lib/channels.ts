import type { Guild, GuildTextBasedChannel } from "discord.js";
import { log } from "./logger";

/** Resolves a channel ID from settings to a channel the bot can post in, or null. */
export async function textChannel(guild: Guild, channelId: string | null | undefined): Promise<GuildTextBasedChannel | null> {
  if (!channelId) return null;
  try {
    const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId));
    if (!channel || !channel.isTextBased()) return null;
    const me = guild.members.me;
    if (me && !channel.permissionsFor(me)?.has(["ViewChannel", "SendMessages"])) {
      log.warn(`Missing permission to post in #${channel.name} (${guild.name})`);
      return null;
    }
    return channel;
  } catch {
    return null;
  }
}
