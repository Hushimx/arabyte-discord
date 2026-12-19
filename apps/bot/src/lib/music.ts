import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  escapeMarkdown,
  type Client,
  type Guild,
  type User,
} from "discord.js";
import { LavalinkManager, NodeType, type Player, type RepeatMode, type Track, type UnresolvedTrack } from "lavalink-client";
import type { BotEnv } from "../env";
import { colors } from "./brand";
import { textChannel } from "./channels";
import { log } from "./logger";

declare module "lavalink-client" {
  /** Who asked for a track. Kept small: it travels with every queued track. */
  interface TrackRequester {
    id: string;
    name: string;
  }
}

export const DEFAULT_VOLUME = 80;
export const MAX_VOLUME = 150;
/** Most tracks one playlist or album can add at once. */
export const MAX_PLAYLIST_TRACKS = 300;
/** Leave this long after the queue runs out. */
const IDLE_LEAVE_MS = 2 * 60_000;
/** Leave this long after the last listener goes. */
const ALONE_LEAVE_MS = 2 * 60_000;

/** Player data keys. */
const NOW_PLAYING_MESSAGE = "nowPlayingMessageId";

type AnyTrack = Track | UnresolvedTrack;

/** 3:07, 1:02:09, or LIVE. */
export function formatTime(ms: number | undefined, isStream = false): string {
  if (isStream) return "LIVE";
  if (!ms || ms < 0 || !Number.isFinite(ms)) return "0:00";
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Reads "90", "1:30" or "1:02:30" as milliseconds, or null. */
export function parseTime(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d{1,4}$/.test(p))) return null;
  const seconds = parts.reduce((acc, p) => acc * 60 + Number(p), 0);
  return seconds * 1000;
}

export function isUrl(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

export function isSoundCloudUrl(text: string): boolean {
  return /^https?:\/\/(?:www\.|m\.|on\.)?soundcloud\.com\/\S+$|^https?:\/\/snd\.sc\/\S+$/i.test(text.trim());
}

/**
 * The words to search YouTube with for a SoundCloud link ("Song by Artist"), read from SoundCloud's oEmbed.
 * Used when the audio server can't stream a SoundCloud track.
 * Returns null for playlists (sets) and when SoundCloud doesn't answer.
 */
export async function soundCloudSearchWords(url: string): Promise<string | null> {
  if (/\/sets\//i.test(url)) return null;
  try {
    const res = await fetch(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string };
    return data.title?.trim() || null;
  } catch {
    return null;
  }
}

const SOURCE_LABELS: Record<string, string> = {
  youtube: "YouTube",
  ytmusic: "YouTube Music",
  soundcloud: "SoundCloud",
  spotify: "Spotify",
  bandcamp: "Bandcamp",
  twitch: "Twitch",
  vimeo: "Vimeo",
  http: "Link",
};

export function sourceLabel(track: AnyTrack): string {
  const name = track.info.sourceName ?? "";
  return SOURCE_LABELS[name] ?? name;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A track as one line of markdown: linked title, artist and length. */
export function trackLine(track: AnyTrack, max = 80): string {
  const title = escapeMarkdown(clip(track.info.title || "Unknown title", max));
  const linked = track.info.uri ? `[${title}](${track.info.uri})` : title;
  const author = track.info.author ? ` · ${escapeMarkdown(clip(track.info.author, 40))}` : "";
  return `${linked}${author} \`${formatTime(track.info.duration, track.info.isStream)}\``;
}

function progressBar(position: number, duration: number, size = 14): string {
  const ratio = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
  const at = Math.min(size - 1, Math.round(ratio * (size - 1)));
  return Array.from({ length: size }, (_, i) => (i === at ? "●" : "─")).join("");
}

const LOOP_LABELS: Record<RepeatMode, string> = { off: "Off", track: "This song", queue: "Whole queue" };
export const loopLabel = (mode: RepeatMode) => LOOP_LABELS[mode];

export function nowPlayingEmbed(player: Player, track: AnyTrack, withProgress = false): EmbedBuilder {
  const embed = new EmbedBuilder()
    .setColor(colors.accent)
    .setAuthor({ name: `Now playing · ${sourceLabel(track)}` })
    .setDescription(trackLine(track, 120));
  if (withProgress && !track.info.isStream) {
    const pos = player.position;
    const dur = track.info.duration ?? 0;
    embed.addFields({ name: "\u200b", value: `\`${formatTime(pos)}\` ${progressBar(pos, dur)} \`${formatTime(dur)}\`` });
  }
  const fields = [
    { name: "Requested by", value: track.requester ? `<@${track.requester.id}>` : "Unknown", inline: true },
    { name: "Up next", value: `${player.queue.tracks.length} in queue`, inline: true },
    { name: "Loop", value: loopLabel(player.repeatMode), inline: true },
  ];
  embed.addFields(fields);
  if (track.info.artworkUrl) embed.setThumbnail(track.info.artworkUrl);
  const mirroredFrom = track.userData?.mirroredFrom;
  if (track.info.sourceName === "spotify") embed.setFooter({ text: "Spotify track, played from YouTube" });
  else if (typeof mirroredFrom === "string") embed.setFooter({ text: `${mirroredFrom} track, played from YouTube` });
  return embed;
}

/** The buttons under the now-playing message. */
export function controls(player: Player): ActionRowBuilder<ButtonBuilder>[] {
  const loopNext: Record<RepeatMode, string> = { off: "🔁", track: "🔂", queue: "🔁" };
  return [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("music:toggle")
        .setEmoji(player.paused ? "▶️" : "⏸️")
        .setLabel(player.paused ? "Resume" : "Pause")
        .setStyle(player.paused ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:skip").setEmoji("⏭️").setLabel("Skip").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:stop").setEmoji("⏹️").setLabel("Stop").setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("music:loop")
        .setEmoji(loopNext[player.repeatMode])
        .setLabel(`Loop: ${loopLabel(player.repeatMode)}`)
        .setStyle(player.repeatMode === "off" ? ButtonStyle.Secondary : ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("music:queue").setEmoji("📜").setLabel("Queue").setStyle(ButtonStyle.Secondary),
    ),
  ];
}

export function requesterOf(user: User): { id: string; name: string } {
  return { id: user.id, name: user.username };
}

/** Takes the buttons off the last now-playing message, so old messages can't control a new song. */
async function retireNowPlaying(client: Client, player: Player, remove = false): Promise<void> {
  const messageId = player.getData<string | undefined>(NOW_PLAYING_MESSAGE);
  if (!messageId || !player.textChannelId) return;
  player.deleteData(NOW_PLAYING_MESSAGE);
  const guild = client.guilds.cache.get(player.guildId);
  const channel = guild ? await textChannel(guild, player.textChannelId) : null;
  const message = await channel?.messages.fetch(messageId).catch(() => null);
  if (!message) return;
  if (remove) await message.delete().catch(() => undefined);
  else await message.edit({ components: [] }).catch(() => undefined);
}

/** Refreshes the buttons on the current now-playing message (after pause, loop and so on). */
export async function refreshControls(client: Client, player: Player): Promise<void> {
  const messageId = player.getData<string | undefined>(NOW_PLAYING_MESSAGE);
  const track = player.queue.current;
  if (!messageId || !track || !player.textChannelId) return;
  const guild = client.guilds.cache.get(player.guildId);
  const channel = guild ? await textChannel(guild, player.textChannelId) : null;
  const message = await channel?.messages.fetch(messageId).catch(() => null);
  await message?.edit({ embeds: [nowPlayingEmbed(player, track)], components: controls(player) }).catch(() => undefined);
}

async function post(client: Client, player: Player, embed: EmbedBuilder, components: ActionRowBuilder<ButtonBuilder>[] = []) {
  if (!player.textChannelId) return null;
  const guild = client.guilds.cache.get(player.guildId);
  const channel = guild ? await textChannel(guild, player.textChannelId) : null;
  return (await channel?.send({ embeds: [embed], components }).catch(() => null)) ?? null;
}

function humansListening(guild: Guild, channelId: string | null): number {
  if (!channelId) return 0;
  const channel = guild.channels.cache.get(channelId);
  if (!channel?.isVoiceBased()) return 0;
  return channel.members.filter((m) => !m.user.bot).size;
}

/** Sets up the music player manager, or returns undefined when Lavalink isn't configured. */
export function createMusic(client: Client, env: BotEnv): LavalinkManager | undefined {
  if (!env.lavalink) {
    log.warn("LAVALINK_PASSWORD isn't set, so music commands are off.");
    return undefined;
  }

  const music = new LavalinkManager({
    nodes: [
      {
        id: "main",
        // The audio server is NodeLink, which speaks Lavalink's protocol.
        nodeType: NodeType.NodeLink,
        host: env.lavalink.host,
        port: env.lavalink.port,
        authorization: env.lavalink.password,
        // The audio server may start after the bot, so keep trying.
        retryAmount: 1000,
        retryDelay: 10_000,
      },
    ],
    sendToShard: (guildId, payload) => client.guilds.cache.get(guildId)?.shard?.send(payload),
    autoSkip: true,
    client: { id: env.clientId, username: "Arabyte" },
    playerOptions: {
      defaultSearchPlatform: "ytsearch",
      // Show the volume people set, without lavalink-client scaling it down.
      volumeDecrementer: 1,
      onDisconnect: { autoReconnect: false, destroyPlayer: true },
      onEmptyQueue: { destroyAfterMs: IDLE_LEAVE_MS },
      requesterTransformer: (r) => {
        const user = r as Partial<User> & { name?: string };
        return { id: String(user.id ?? "0"), name: String(user.username ?? user.name ?? "someone") };
      },
    },
    queueOptions: { maxPreviousTracks: 10 },
    // A failed automatic leave (the idle timer) is logged instead of crashing the process.
    catchLifeCycleRejections: true,
  });

  client.on(Events.Raw, (packet) => void music.sendRawData(packet));
  client.once(Events.ClientReady, (ready) => {
    music.init({ id: ready.user.id, username: ready.user.username }).catch((err) => log.error("Starting music failed:", err));
  });

  music.nodeManager.on("connect", (node) => log.info(`Music server connected (${node.id}).`));
  music.nodeManager.on("reconnecting", (node) => log.warn(`Music server ${node.id} is unreachable, retrying.`));
  music.nodeManager.on("disconnect", (node, reason) => log.warn(`Music server ${node.id} disconnected:`, reason));
  music.nodeManager.on("error", (node, err) => log.warn(`Music server ${node.id} error:`, err?.message ?? err));

  music.on("trackStart", async (player, track) => {
    if (!track) return;
    await retireNowPlaying(client, player, true);
    const message = await post(client, player, nowPlayingEmbed(player, track), controls(player));
    if (message) player.setData(NOW_PLAYING_MESSAGE, message.id);
  });

  music.on("trackError", async (player, track, payload) => {
    const reason = payload.exception?.message ?? payload.error ?? "unknown error";
    log.warn(`Couldn't play "${track?.info.title}" in ${player.guildId}: ${reason}`);
    await post(
      client,
      player,
      new EmbedBuilder().setColor(colors.danger).setDescription(`✖ Couldn't play ${track ? trackLine(track) : "that track"}\n> ${clip(String(reason), 300)}`),
    );
  });

  music.on("trackStuck", async (player, track) => {
    await post(client, player, new EmbedBuilder().setColor(colors.warn).setDescription(`⚠ ${track ? trackLine(track) : "The track"} got stuck, skipping it.`));
  });

  music.on("queueEnd", async (player) => {
    await retireNowPlaying(client, player);
    await post(
      client,
      player,
      new EmbedBuilder().setColor(colors.muted).setDescription(`The queue is done. I'll leave in ${IDLE_LEAVE_MS / 60_000} minutes unless someone adds more with \`/play\`.`),
    );
  });

  music.on("playerDestroy", async (player) => {
    clearAloneTimer(player.guildId);
    await retireNowPlaying(client, player);
  });

  // Leave when nobody is left to listen.
  const aloneTimers = new Map<string, NodeJS.Timeout>();
  function clearAloneTimer(guildId: string) {
    const t = aloneTimers.get(guildId);
    if (t) clearTimeout(t);
    aloneTimers.delete(guildId);
  }
  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    const guild = newState.guild;
    const player = music.getPlayer(guild.id);
    if (!player?.voiceChannelId) return;
    if (oldState.channelId !== player.voiceChannelId && newState.channelId !== player.voiceChannelId) return;
    if (humansListening(guild, player.voiceChannelId) > 0) {
      clearAloneTimer(guild.id);
      return;
    }
    if (aloneTimers.has(guild.id)) return;
    aloneTimers.set(
      guild.id,
      setTimeout(async () => {
        aloneTimers.delete(guild.id);
        const current = music.getPlayer(guild.id);
        if (!current || humansListening(guild, current.voiceChannelId) > 0) return;
        await post(client, current, new EmbedBuilder().setColor(colors.muted).setDescription("Everyone left the voice channel, so I stopped the music."));
        await current.destroy("everyone left").catch(() => undefined);
      }, ALONE_LEAVE_MS),
    );
  });

  return music;
}
