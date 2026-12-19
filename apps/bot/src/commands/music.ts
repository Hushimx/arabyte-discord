import {
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  escapeMarkdown,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
} from "discord.js";
import type { LavalinkManager, Player, RepeatMode, SearchPlatform, Track, UnresolvedTrack } from "lavalink-client";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { okEmbed, replyError, replyOk } from "../lib/embeds";
import {
  DEFAULT_VOLUME,
  MAX_PLAYLIST_TRACKS,
  MAX_VOLUME,
  controls,
  formatTime,
  isSoundCloudUrl,
  isUrl,
  loopLabel,
  nowPlayingEmbed,
  parseTime,
  refreshControls,
  requesterOf,
  soundCloudSearchWords,
  trackLine,
} from "../lib/music";
import type { ButtonHandler, Command } from "./types";

type Interaction = ChatInputCommandInteraction<"cached"> | ButtonInteraction<"cached">;
type Loaded = Awaited<ReturnType<Player["search"]>>;

const isSpotifyUrl = (text: string) => /^https?:\/\/(?:open\.)?spotify\.com\//i.test(text.trim()) || /^https?:\/\/spotify\.link\//i.test(text.trim());

const failed = (r: Loaded) => r.loadType === "error" || r.loadType === "empty" || r.tracks.length === 0;

/**
 * Searches, and falls back to YouTube when SoundCloud can't be played (lavaplayer can't decode SoundCloud's
 * current streams yet). Once that's fixed upstream, SoundCloud loads directly again and the fallback goes unused.
 */
async function load(player: Player, query: string, source: SearchPlatform, requester: ReturnType<typeof requesterOf>): Promise<{ result: Loaded; note?: string }> {
  const direct = await player.search(isUrl(query) ? query : { query, source }, requester).catch((err: unknown) => {
    if (!isSoundCloudUrl(query) && !isSpotifyUrl(query) && source !== "scsearch") throw err;
    return null;
  });
  if (direct && !failed(direct)) return { result: direct };

  if (isSpotifyUrl(query) && (!direct || direct.loadType === "error")) {
    throw new Error("Spotify links aren't working on this server yet. An admin needs to add the Spotify API keys (see the README).");
  }

  if (isSoundCloudUrl(query)) {
    const words = await soundCloudSearchWords(query);
    if (!words) {
      if (direct) return { result: direct };
      throw new Error("SoundCloud playlists can't be played right now. Try a single song link.");
    }
    const result = await player.search({ query: words, source: "ytsearch" }, requester);
    if (!failed(result)) {
      const first = result.tracks[0]!;
      first.userData = { ...(first.userData ?? {}), mirroredFrom: "SoundCloud" };
      // Keep only the best match: a search gives many results, the link was one song.
      result.tracks.length = 1;
      result.loadType = "track";
      return { result, note: "SoundCloud can't stream right now, so I found it on YouTube." };
    }
    return { result };
  }
  if (source === "scsearch") {
    const result = await player.search({ query, source: "ytsearch" }, requester);
    return { result, note: "SoundCloud search isn't working right now, so I searched YouTube." };
  }
  return { result: direct! };
}
const QUEUE_PAGE_SIZE = 10;

/**
 * Checks that music is on, the member is in a voice channel, and (when a player exists) that it's the bot's channel.
 * Replies with the problem and returns null when something is off.
 */
async function voiceCheck(
  interaction: Interaction,
  ctx: BotContext,
  needPlayer: boolean,
): Promise<{ music: LavalinkManager; player: Player | undefined; channelId: string } | null> {
  const music = ctx.music;
  if (!music) {
    await replyError(interaction, "Music isn't set up on this bot yet.");
    return null;
  }
  if (!music.useable) {
    await replyError(interaction, "The music server is still starting. Try again in a few seconds.");
    return null;
  }
  const channelId = interaction.member.voice.channelId;
  const player = music.getPlayer(interaction.guildId);
  if (needPlayer && !player?.queue.current) {
    await replyError(interaction, "Nothing is playing right now.");
    return null;
  }
  if (!channelId) {
    await replyError(interaction, "Join a voice channel first.");
    return null;
  }
  if (player?.voiceChannelId && player.voiceChannelId !== channelId) {
    await replyError(interaction, `I'm playing in <#${player.voiceChannelId}>. Join it to control the music.`);
    return null;
  }
  return { music, player, channelId };
}

const SOURCES: { name: string; value: SearchPlatform }[] = [
  { name: "YouTube", value: "ytsearch" },
  { name: "YouTube Music", value: "ytmsearch" },
  { name: "SoundCloud", value: "scsearch" },
];

export const play: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("play")
    .setDescription("Play a song or playlist: a name, or a YouTube, Spotify or SoundCloud link.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName("query").setDescription("Song name or link").setRequired(true).setMaxLength(500))
    .addStringOption((o) =>
      o
        .setName("source")
        .setDescription("Where to search when you type a name (default: YouTube)")
        .addChoices(...SOURCES),
    )
    .addBooleanOption((o) => o.setName("next").setDescription("Put it at the front of the queue")),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, false);
    if (!check) return;
    const { music, channelId } = check;
    const voice = interaction.guild.channels.cache.get(channelId);
    const me = interaction.guild.members.me;
    if (!voice?.isVoiceBased() || !me) return replyError(interaction, "I couldn't find your voice channel.");
    const perms = voice.permissionsFor(me);
    if (!perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
      return replyError(interaction, `I need **Connect** and **Speak** in ${voice.toString()}.`);
    }
    if (voice.userLimit > 0 && voice.members.size >= voice.userLimit && !voice.members.has(me.id) && !perms.has(PermissionFlagsBits.MoveMembers)) {
      return replyError(interaction, `${voice.toString()} is full.`);
    }

    await interaction.deferReply();
    const query = interaction.options.getString("query", true).trim();
    const source = (interaction.options.getString("source") ?? "ytsearch") as SearchPlatform;
    const next = interaction.options.getBoolean("next") ?? false;

    const existing = music.getPlayer(interaction.guildId);
    const player =
      existing ??
      music.createPlayer({
        guildId: interaction.guildId,
        voiceChannelId: channelId,
        textChannelId: interaction.channelId,
        selfDeaf: true,
        volume: DEFAULT_VOLUME,
      });
    const leaveIfIdle = async () => {
      if (!existing && !player.queue.current && player.queue.tracks.length === 0) await player.destroy("nothing found").catch(() => undefined);
    };

    let result: Loaded;
    let note: string | undefined;
    try {
      if (!player.connected) await player.connect();
      ({ result, note } = await load(player, query, source, requesterOf(interaction.user)));
    } catch (err) {
      await leaveIfIdle();
      return replyError(interaction, `Couldn't load that: ${escapeMarkdown(String((err as Error)?.message ?? err)).slice(0, 300)}`);
    }

    if (result.loadType === "error") {
      await leaveIfIdle();
      return replyError(interaction, `Couldn't load that: ${escapeMarkdown(result.exception?.message ?? "unknown error").slice(0, 300)}`);
    }
    if (result.loadType === "empty" || result.tracks.length === 0) {
      await leaveIfIdle();
      return replyError(interaction, "Nothing found. Try other words or a link.");
    }

    const wasIdle = !player.playing && !player.paused && !player.queue.current;
    let text: string;
    if (result.loadType === "playlist") {
      const tracks = result.tracks.slice(0, MAX_PLAYLIST_TRACKS) as (Track | UnresolvedTrack)[];
      await player.queue.add(tracks, next ? 0 : undefined);
      const name = escapeMarkdown(result.playlist?.title ?? result.playlist?.name ?? "the playlist");
      const cut = result.tracks.length > tracks.length ? ` (the first ${tracks.length} of ${result.tracks.length})` : "";
      text = `📜 Added **${tracks.length}** songs from **${name}**${cut}.`;
    } else {
      const track = result.tracks[0]!;
      await player.queue.add(track, next ? 0 : undefined);
      const position = next ? 1 : player.queue.tracks.length;
      text = wasIdle ? `▶️ Starting ${trackLine(track)}` : `➕ Added ${trackLine(track)} · #${position} in the queue`;
    }
    if (wasIdle) await player.play();
    if (note) text += `\n-# ${note}`;
    await interaction.editReply({ embeds: [okEmbed(text)] });
  },
};

export const skip: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("skip")
    .setDescription("Skip the current song.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName("to").setDescription("Jump to this queue number instead").setMinValue(1)),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const player = check.player;
    const to = interaction.options.getInteger("to");
    if (to && to > player.queue.tracks.length) return replyError(interaction, `The queue only has ${player.queue.tracks.length} songs.`);
    const skipped = player.queue.current!;
    await skipOrStop(player, to ?? 0);
    await interaction.reply({ embeds: [okEmbed(`⏭️ ${interaction.user.toString()} skipped ${trackLine(skipped)}`)] });
  },
};

/** Skips; when nothing is queued, stops the song but stays in the channel (the idle timer handles leaving). */
async function skipOrStop(player: Player, to = 0): Promise<void> {
  if (player.queue.tracks.length === 0) await player.stopPlaying(false, false);
  else await player.skip(to, false);
}

export const stop: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Stop the music, clear the queue and leave the voice channel.")
    .setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, false);
    if (!check) return;
    if (!check.player) return replyError(interaction, "I'm not in a voice channel.");
    await check.player.destroy("stopped");
    await interaction.reply({ embeds: [okEmbed(`⏹️ ${interaction.user.toString()} stopped the music.`)] });
  },
};

export const pause: Command = {
  category: "Music",
  data: new SlashCommandBuilder().setName("pause").setDescription("Pause the music.").setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    if (check.player.paused) return replyError(interaction, "It's already paused. Use `/resume`.");
    await check.player.pause();
    await refreshControls(interaction.client, check.player);
    await interaction.reply({ embeds: [okEmbed(`⏸️ Paused by ${interaction.user.toString()}.`)] });
  },
};

export const resume: Command = {
  category: "Music",
  data: new SlashCommandBuilder().setName("resume").setDescription("Resume the music.").setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    if (!check.player.paused) return replyError(interaction, "It isn't paused.");
    await check.player.resume();
    await refreshControls(interaction.client, check.player);
    await interaction.reply({ embeds: [okEmbed(`▶️ Resumed by ${interaction.user.toString()}.`)] });
  },
};

function queueEmbed(player: Player, page: number): EmbedBuilder {
  const tracks = player.queue.tracks;
  const pages = Math.max(1, Math.ceil(tracks.length / QUEUE_PAGE_SIZE));
  const p = Math.min(Math.max(1, page), pages);
  const start = (p - 1) * QUEUE_PAGE_SIZE;
  const lines = tracks.slice(start, start + QUEUE_PAGE_SIZE).map((t, i) => `\`${start + i + 1}.\` ${trackLine(t, 60)}`);
  const current = player.queue.current;
  const total = tracks.reduce((sum, t) => sum + (t.info.isStream ? 0 : (t.info.duration ?? 0)), 0);
  return new EmbedBuilder()
    .setColor(colors.accent)
    .setTitle("Queue")
    .setDescription(
      [
        current ? `**Now:** ${trackLine(current, 70)}` : "Nothing playing.",
        "",
        lines.length ? lines.join("\n") : "Nothing queued. Add songs with `/play`.",
      ].join("\n"),
    )
    .setFooter({ text: `${tracks.length} songs · ${formatTime(total)} · Loop: ${loopLabel(player.repeatMode)} · Page ${p}/${pages}` });
}

export const queue: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("queue")
    .setDescription("See what's playing and what's next.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName("page").setDescription("Page number").setMinValue(1)),
  async execute(interaction, ctx) {
    const player = ctx.music?.getPlayer(interaction.guildId);
    if (!player?.queue.current && !player?.queue.tracks.length) return replyError(interaction, "The queue is empty.");
    await interaction.reply({ embeds: [queueEmbed(player, interaction.options.getInteger("page") ?? 1)], flags: MessageFlags.Ephemeral });
  },
};

export const nowplaying: Command = {
  category: "Music",
  data: new SlashCommandBuilder().setName("nowplaying").setDescription("Show the song that's playing.").setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    const player = ctx.music?.getPlayer(interaction.guildId);
    const track = player?.queue.current;
    if (!player || !track) return replyError(interaction, "Nothing is playing right now.");
    await interaction.reply({ embeds: [nowPlayingEmbed(player, track, true)], flags: MessageFlags.Ephemeral });
  },
};

export const volume: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("volume")
    .setDescription("Set the music volume.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName("level").setDescription(`1 to ${MAX_VOLUME} (default ${DEFAULT_VOLUME})`).setMinValue(1).setMaxValue(MAX_VOLUME).setRequired(true)),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const level = interaction.options.getInteger("level", true);
    await check.player.setVolume(level);
    await interaction.reply({ embeds: [okEmbed(`🔊 Volume set to **${level}%** by ${interaction.user.toString()}.`)] });
  },
};

export const loop: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("loop")
    .setDescription("Repeat the song or the whole queue.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName("mode")
        .setDescription("What to repeat")
        .setRequired(true)
        .addChoices({ name: "Off", value: "off" }, { name: "This song", value: "track" }, { name: "Whole queue", value: "queue" }),
    ),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const mode = interaction.options.getString("mode", true) as RepeatMode;
    await check.player.setRepeatMode(mode);
    await refreshControls(interaction.client, check.player);
    await interaction.reply({ embeds: [okEmbed(`🔁 Loop: **${loopLabel(mode)}**`)] });
  },
};

export const shuffle: Command = {
  category: "Music",
  data: new SlashCommandBuilder().setName("shuffle").setDescription("Shuffle the queue.").setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    if (check.player.queue.tracks.length < 2) return replyError(interaction, "There's not enough in the queue to shuffle.");
    await check.player.queue.shuffle();
    await interaction.reply({ embeds: [okEmbed(`🔀 Shuffled ${check.player.queue.tracks.length} songs.`)] });
  },
};

export const remove: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("remove")
    .setDescription("Remove a song from the queue.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName("number").setDescription("Its number in /queue").setMinValue(1).setRequired(true)),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const n = interaction.options.getInteger("number", true);
    const tracks = check.player.queue.tracks;
    if (n > tracks.length) return replyError(interaction, `The queue only has ${tracks.length} songs.`);
    const track = tracks[n - 1]!;
    await check.player.queue.splice(n - 1, 1);
    await replyOk(interaction, `Removed ${trackLine(track)}`);
  },
};

export const seek: Command = {
  category: "Music",
  data: new SlashCommandBuilder()
    .setName("seek")
    .setDescription("Jump to a time in the song.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName("time").setDescription("For example 1:30, or 90 for 90 seconds").setRequired(true).setMaxLength(10)),
  async execute(interaction, ctx) {
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const track = check.player.queue.current!;
    if (!track.info.isSeekable || track.info.isStream) return replyError(interaction, "You can't seek in this track.");
    const ms = parseTime(interaction.options.getString("time", true));
    if (ms === null) return replyError(interaction, "Write the time like 1:30 or 90.");
    if (ms >= (track.info.duration ?? 0)) return replyError(interaction, `The song is only ${formatTime(track.info.duration)} long.`);
    await check.player.seek(ms);
    await replyOk(interaction, `⏩ Jumped to **${formatTime(ms)}**.`);
  },
};

/** Buttons under the now-playing message: music:toggle | skip | stop | loop | queue */
export const musicButtons: ButtonHandler = {
  prefix: "music",
  async run(interaction, args, ctx) {
    const action = args[0];
    if (action === "queue") {
      const player = ctx.music?.getPlayer(interaction.guildId);
      if (!player) return replyError(interaction, "Nothing is playing right now.");
      await interaction.reply({ embeds: [queueEmbed(player, 1)], flags: MessageFlags.Ephemeral });
      return;
    }
    const check = await voiceCheck(interaction, ctx, true);
    if (!check?.player) return;
    const player = check.player;
    const who = interaction.user.toString();

    if (action === "toggle") {
      if (player.paused) await player.resume();
      else await player.pause();
      await interaction.update({ embeds: [nowPlayingEmbed(player, player.queue.current!)], components: controls(player) });
    } else if (action === "loop") {
      const order: RepeatMode[] = ["off", "track", "queue"];
      const nextMode = order[(order.indexOf(player.repeatMode) + 1) % order.length]!;
      await player.setRepeatMode(nextMode);
      await interaction.update({ embeds: [nowPlayingEmbed(player, player.queue.current!)], components: controls(player) });
    } else if (action === "skip") {
      const skipped = player.queue.current!;
      await skipOrStop(player);
      await interaction.reply({ embeds: [okEmbed(`⏭️ ${who} skipped ${trackLine(skipped)}`)] });
    } else if (action === "stop") {
      await player.destroy("stopped");
      await interaction.reply({ embeds: [okEmbed(`⏹️ ${who} stopped the music.`)] });
    }
  },
};

export const musicCommands: Command[] = [play, skip, stop, pause, resume, queue, nowplaying, volume, loop, shuffle, remove, seek];
