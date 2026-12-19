import { Events, type Client, type Guild, type VoiceState } from "discord.js";
import { VOICE_XP_PER_MINUTE } from "@arabyte/core";
import type { BotContext } from "../context";
import { log } from "../lib/logger";
import { grantXp } from "../lib/xp";

/**
 * Voice XP: members earn XP for every full minute they spend in voice, while
 * unmuted, not deafened, outside the AFK channel, and with at least one other person there.
 */
const sessions = new Map<string, number>(); // guildId:userId → start of the current counted stretch

const keyOf = (guildId: string, userId: string) => `${guildId}:${userId}`;

function counts(state: VoiceState): boolean {
  return (
    !!state.channelId &&
    !!state.member &&
    !state.member.user.bot &&
    state.channelId !== state.guild.afkChannelId &&
    !state.selfMute &&
    !state.selfDeaf &&
    !state.serverMute &&
    !state.serverDeaf
  );
}

function humansIn(guild: Guild, channelId: string | null): number {
  if (!channelId) return 0;
  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isVoiceBased()) return 0;
  return channel.members.filter((m) => !m.user.bot).size;
}

/**
 * Pays out the full minutes counted so far. `minHumans` is how many people must be in `channelId`
 * for those minutes to count (the member included when they are still listed there).
 */
async function settle(
  ctx: BotContext,
  guild: Guild,
  userId: string,
  channelId: string | null,
  keepGoing: boolean,
  minHumans: number,
) {
  const key = keyOf(guild.id, userId);
  const start = sessions.get(key);
  if (start === undefined) return;
  const minutes = Math.floor((Date.now() - start) / 60_000);
  if (keepGoing) sessions.set(key, start + minutes * 60_000);
  else sessions.delete(key);
  if (minutes < 1 || humansIn(guild, channelId) < minHumans) return;

  const settings = await ctx.settings.get(guild.id);
  if (!settings.levelingEnabled || !settings.voiceXpEnabled) return;
  const member = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
  if (!member) return;
  await grantXp(ctx, member, "voice", minutes * VOICE_XP_PER_MINUTE, { voiceMinutes: minutes }, null);
}

export function registerVoice(client: Client, ctx: BotContext): void {
  client.on(Events.VoiceStateUpdate, async (before, after) => {
    const userId = after.id;
    const key = keyOf(after.guild.id, userId);
    try {
      const wasCounting = sessions.has(key);
      const nowCounts = counts(after);
      if (wasCounting && (!nowCounts || before.channelId !== after.channelId)) {
        // If they left or moved, the old channel no longer lists them, so one other person is enough.
        const stillThere = after.channelId === before.channelId;
        await settle(ctx, after.guild, userId, before.channelId, false, stillThere ? 2 : 1);
      }
      if (nowCounts && !sessions.has(key)) sessions.set(key, Date.now());
    } catch (err) {
      log.error("Voice XP failed:", err);
    }
  });

  // Pick up people who were already in voice when the bot started.
  client.once(Events.ClientReady, () => {
    for (const guild of client.guilds.cache.values()) {
      for (const state of guild.voiceStates.cache.values()) {
        if (counts(state)) sessions.set(keyOf(guild.id, state.id), Date.now());
      }
    }
  });

  // Every 5 minutes, pay out long sessions so level-ups happen while people are still talking.
  setInterval(async () => {
    for (const key of [...sessions.keys()]) {
      const [guildId, userId] = key.split(":") as [string, string];
      const guild = client.guilds.cache.get(guildId);
      const state = guild?.voiceStates.cache.get(userId);
      if (!guild || !state || !counts(state)) {
        sessions.delete(key);
        continue;
      }
      await settle(ctx, guild, userId, state.channelId, true, 2).catch((err) => log.error("Voice XP tick failed:", err));
    }
  }, 5 * 60_000).unref();
}
