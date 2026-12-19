import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Guild,
  type SlashCommandStringOption,
} from "discord.js";
import {
  countRankedMembers,
  getLeaderboard,
  getMember,
  getRankPosition,
  levelOf,
  progressFor,
  resetMember,
  setXp,
  type Db,
  type LevelType,
  type MemberLevelRow,
} from "@arabyte/core";
import { colors } from "../lib/brand";
import { fetchAvatar, renderRankCard, type RankStats } from "../lib/cards";
import { replyError, replyOk } from "../lib/embeds";
import { syncRewardRoles } from "../lib/xp";
import type { Command } from "./types";

const LABEL: Record<LevelType, string> = { chat: "chat", voice: "voice" };

const typeOption = (o: SlashCommandStringOption, description: string) =>
  o
    .setName("type")
    .setDescription(description)
    .addChoices({ name: "Chat", value: "chat" }, { name: "Voice", value: "voice" });

async function statsFor(db: Db, guild: Guild, row: MemberLevelRow | undefined, type: LevelType): Promise<RankStats> {
  const { xp } = levelOf(row, type);
  const progress = progressFor(xp);
  return {
    rank: await getRankPosition(db, guild.id, type, xp),
    level: progress.level,
    current: progress.current,
    needed: progress.needed,
    totalXp: xp,
  };
}

export const rank: Command = {
  category: "Levels",
  data: new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Show your chat and voice levels, or someone else's.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName("member").setDescription("Whose card to show")),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member") ?? interaction.user;
    if (user.bot) return replyError(interaction, "Bots don't earn XP.");
    await interaction.deferReply();
    const settings = await ctx.settings.get(interaction.guildId);
    const row = await getMember(ctx.db, interaction.guildId, user.id);
    const [chat, voice] = await Promise.all([
      statsFor(ctx.db, interaction.guild, row, "chat"),
      statsFor(ctx.db, interaction.guild, row, "voice"),
    ]);
    const member = interaction.guild.members.cache.get(user.id) ?? (await interaction.guild.members.fetch(user.id).catch(() => null));
    const png = await renderRankCard({
      displayName: member?.displayName ?? user.displayName,
      username: user.username,
      avatar: await fetchAvatar((member ?? user).displayAvatarURL({ extension: "png", size: 256 })),
      chat,
      voice,
      accent: settings.accentColor,
    });
    await interaction.editReply({ files: [new AttachmentBuilder(png, { name: "rank.png" })] });
  },
};

const PAGE_SIZE = 10;

export const leaderboard: Command = {
  category: "Levels",
  data: new SlashCommandBuilder()
    .setName("leaderboard")
    .setDescription("The server's most active members, by chat or voice level.")
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => typeOption(o, "Chat level or voice level (default: chat)"))
    .addIntegerOption((o) => o.setName("page").setDescription("Page number").setMinValue(1)),
  async execute(interaction, ctx) {
    const type = (interaction.options.getString("type") ?? "chat") as LevelType;
    const page = interaction.options.getInteger("page") ?? 1;
    const [rows, total] = await Promise.all([
      getLeaderboard(ctx.db, interaction.guildId, type, PAGE_SIZE, (page - 1) * PAGE_SIZE),
      countRankedMembers(ctx.db, interaction.guildId, type),
    ]);
    if (rows.length === 0) {
      const empty = type === "chat" ? "Nobody has earned chat XP yet. Start chatting!" : "Nobody has earned voice XP yet. Hop in a voice channel!";
      return replyError(interaction, page === 1 ? empty : "That page is empty.");
    }
    const lines = rows.map((r, i) => {
      const n = (page - 1) * PAGE_SIZE + i + 1;
      const medal = n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : `\`#${n}\``;
      const { xp, level } = levelOf(r, type);
      const extra = type === "voice" ? ` · ${Math.floor(r.voiceMinutes / 60)}h ${r.voiceMinutes % 60}m` : "";
      return `${medal} <@${r.userId}> · level **${level}** · ${xp.toLocaleString("en")} xp${extra}`;
    });
    const embed = new EmbedBuilder()
      .setColor(type === "chat" ? colors.accent : colors.voice)
      .setTitle(`${type === "chat" ? "💬 Chat" : "🎙️ Voice"} leaderboard · ${interaction.guild.name}`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Page ${page} of ${Math.max(1, Math.ceil(total / PAGE_SIZE))} · /leaderboard type:${type === "chat" ? "Voice" : "Chat"} for the other one` });
    await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};

export const xp: Command = {
  category: "Levels",
  data: new SlashCommandBuilder()
    .setName("xp")
    .setDescription("Change a member's chat or voice XP.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("give")
        .setDescription("Give (or take, with a negative number) XP.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("XP to add").setRequired(true))
        .addStringOption((o) => typeOption(o, "Chat XP or voice XP (default: chat)")),
    )
    .addSubcommand((s) =>
      s
        .setName("set")
        .setDescription("Set a member's total XP.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("Total XP").setRequired(true).setMinValue(0))
        .addStringOption((o) => typeOption(o, "Chat XP or voice XP (default: chat)")),
    )
    .addSubcommand((s) =>
      s
        .setName("reset")
        .setDescription("Reset a member to level 0.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
        .addStringOption((o) => typeOption(o, "Only reset chat or voice (default: both)")),
    ),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("member", true);
    if (user.bot) return replyError(interaction, "Bots don't earn XP.");
    const guildId = interaction.guildId;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const chosen = interaction.options.getString("type") as LevelType | null;

    if (sub === "reset") {
      await resetMember(ctx.db, guildId, user.id, chosen ?? undefined);
      if (member) await syncRewardRoles(ctx, member);
      return replyOk(interaction, chosen ? `Reset ${user}'s ${LABEL[chosen]} level to 0.` : `Reset ${user}'s chat and voice levels to 0.`);
    }
    const type = chosen ?? "chat";
    const amount = interaction.options.getInteger("amount", true);
    const current = levelOf(await getMember(ctx.db, guildId, user.id), type).xp;
    const result = await setXp(ctx.db, guildId, user.id, type, sub === "give" ? current + amount : amount);
    if (member && result.newLevel !== result.oldLevel) await syncRewardRoles(ctx, member);
    await replyOk(interaction, `${user} now has **${result.xp.toLocaleString("en")} ${LABEL[type]} XP** (${LABEL[type]} level ${result.newLevel}).`);
  },
};
