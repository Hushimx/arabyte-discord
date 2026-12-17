import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  countRankedMembers,
  getLeaderboard,
  getMember,
  getRankPosition,
  progressFor,
  resetMember,
  setXp,
} from "@arabyte/core";
import { colors } from "../lib/brand";
import { fetchAvatar, renderRankCard } from "../lib/cards";
import { replyError, replyOk } from "../lib/embeds";
import { syncRewardRoles } from "../lib/xp";
import type { Command } from "./types";

export const rank: Command = {
  category: "Levels",
  data: new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Show your level card, or someone else's.")
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName("member").setDescription("Whose card to show")),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member") ?? interaction.user;
    if (user.bot) return replyError(interaction, "Bots don't earn XP.");
    await interaction.deferReply();
    const settings = await ctx.settings.get(interaction.guildId);
    const row = await getMember(ctx.db, interaction.guildId, user.id);
    const xp = row?.xp ?? 0;
    const progress = progressFor(xp);
    const position = await getRankPosition(ctx.db, interaction.guildId, xp);
    const member = interaction.guild.members.cache.get(user.id) ?? (await interaction.guild.members.fetch(user.id).catch(() => null));
    const png = await renderRankCard({
      displayName: member?.displayName ?? user.displayName,
      username: user.username,
      avatar: await fetchAvatar((member ?? user).displayAvatarURL({ extension: "png", size: 256 })),
      rank: position,
      level: progress.level,
      current: progress.current,
      needed: progress.needed,
      totalXp: xp,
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
    .setDescription("The server's most active members.")
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName("page").setDescription("Page number").setMinValue(1)),
  async execute(interaction, ctx) {
    const page = interaction.options.getInteger("page") ?? 1;
    const [rows, total] = await Promise.all([
      getLeaderboard(ctx.db, interaction.guildId, PAGE_SIZE, (page - 1) * PAGE_SIZE),
      countRankedMembers(ctx.db, interaction.guildId),
    ]);
    if (rows.length === 0) {
      return replyError(interaction, page === 1 ? "Nobody has earned XP yet. Start chatting!" : "That page is empty.");
    }
    const lines = rows.map((r, i) => {
      const n = (page - 1) * PAGE_SIZE + i + 1;
      const medal = n === 1 ? "🥇" : n === 2 ? "🥈" : n === 3 ? "🥉" : `\`#${n}\``;
      return `${medal} <@${r.userId}> · level **${r.level}** · ${r.xp.toLocaleString("en")} xp`;
    });
    const embed = new EmbedBuilder()
      .setColor(colors.accent)
      .setTitle(`${interaction.guild.name} leaderboard`)
      .setDescription(lines.join("\n"))
      .setFooter({ text: `Page ${page} of ${Math.max(1, Math.ceil(total / PAGE_SIZE))}` });
    await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};

export const xp: Command = {
  category: "Levels",
  data: new SlashCommandBuilder()
    .setName("xp")
    .setDescription("Change a member's XP.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("give")
        .setDescription("Give (or take, with a negative number) XP.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("XP to add").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("set")
        .setDescription("Set a member's total XP.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("Total XP").setRequired(true).setMinValue(0)),
    )
    .addSubcommand((s) =>
      s
        .setName("reset")
        .setDescription("Reset a member to level 0.")
        .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true)),
    ),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const user = interaction.options.getUser("member", true);
    if (user.bot) return replyError(interaction, "Bots don't earn XP.");
    const guildId = interaction.guildId;
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);

    if (sub === "reset") {
      await resetMember(ctx.db, guildId, user.id);
      if (member) await syncRewardRoles(ctx, member, 0);
      return replyOk(interaction, `Reset ${user} to level 0.`);
    }
    const amount = interaction.options.getInteger("amount", true);
    const current = (await getMember(ctx.db, guildId, user.id))?.xp ?? 0;
    const result = await setXp(ctx.db, guildId, user.id, sub === "give" ? current + amount : amount);
    if (member && result.newLevel !== result.oldLevel) await syncRewardRoles(ctx, member, result.newLevel);
    await replyOk(interaction, `${user} now has **${result.xp.toLocaleString("en")} XP** (level ${result.newLevel}).`);
  },
};
