import {
  ChannelType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type SlashCommandStringOption,
  type GuildTextBasedChannel,
  type User,
} from "discord.js";
import { activeWarnings, clearWarnings, createCase, type ModCaseRow } from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { formatDuration, MAX_TIMEOUT_SECONDS, parseDuration } from "../lib/duration";
import { okEmbed, replyError, replyOk } from "../lib/embeds";
import { postCase } from "../lib/modlog";
import { checkHierarchy } from "../lib/perms";
import { noteDestructive } from "../events/protection";
import type { Command } from "./types";

type Interaction = ChatInputCommandInteraction<"cached">;

const reasonOption = (required = false) => (o: SlashCommandStringOption) =>
  o.setName("reason").setDescription("Why (shown in the mod log)").setMaxLength(500).setRequired(required);

function base(name: string, description: string, permission: bigint) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(permission);
}

/** Tells the member by DM before the action. Fails quietly when their DMs are closed. */
async function notify(user: User, text: string): Promise<void> {
  await user.send(text).catch(() => undefined);
}

/** Replies in the channel, then posts the case to the mod log. */
async function finish(interaction: Interaction, ctx: BotContext, c: ModCaseRow, target: User | null, summary: string) {
  const reply = okEmbed(`${summary}\n-# Case #${c.caseNumber}${c.reason ? ` · ${c.reason}` : ""}`);
  if (interaction.deferred || interaction.replied) await interaction.editReply({ embeds: [reply] });
  else await interaction.reply({ embeds: [reply], allowedMentions: { parse: [] } });
  await postCase(ctx, interaction.guild, c, target);
}

async function targetMember(interaction: Interaction, user: User) {
  return interaction.guild.members.cache.get(user.id) ?? (await interaction.guild.members.fetch(user.id).catch(() => null));
}

// ── Ban / unban / kick ──

export const ban: Command = {
  category: "Moderation",
  data: base("ban", "Ban a member from the server.", PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName("member").setDescription("Who to ban").setRequired(true))
    .addStringOption(reasonOption())
    .addIntegerOption((o) =>
      o
        .setName("delete_messages")
        .setDescription("Also delete their recent messages")
        .addChoices(
          { name: "Don't delete", value: 0 },
          { name: "Last hour", value: 3600 },
          { name: "Last 24 hours", value: 86_400 },
          { name: "Last 7 days", value: 604_800 },
        ),
    ),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    const reason = interaction.options.getString("reason");
    const member = await targetMember(interaction, user);
    if (member) {
      const problem = checkHierarchy(interaction.guild, interaction.member, member);
      if (problem) return replyError(interaction, problem);
      if (!member.bannable) return replyError(interaction, "I can't ban that member. Check my role and permissions.");
      await notify(user, `You were banned from **${interaction.guild.name}**.${reason ? ` Reason: ${reason}` : ""}`);
    }
    await interaction.guild.members.ban(user, {
      reason: `${interaction.user.tag}: ${reason ?? "No reason given"}`,
      deleteMessageSeconds: interaction.options.getInteger("delete_messages") ?? 0,
    });
    const c = await createCase(ctx.db, { guildId: interaction.guildId, type: "ban", moderatorId: interaction.user.id, userId: user.id, reason });
    await finish(interaction, ctx, c, user, `Banned **${user.tag}**.`);
    // Bans through the bot show up under the bot's name in the audit log, so count them for anti-nuke here.
    await noteDestructive(ctx, interaction.guild, interaction.user.id, "ban");
  },
};

export const unban: Command = {
  category: "Moderation",
  data: base("unban", "Lift a ban.", PermissionFlagsBits.BanMembers)
    .addUserOption((o) => o.setName("user").setDescription("The banned user (paste their ID)").setRequired(true))
    .addStringOption(reasonOption()),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason");
    const banned = await interaction.guild.bans.fetch(user.id).catch(() => null);
    if (!banned) return replyError(interaction, `${user.tag} isn't banned.`);
    await interaction.guild.members.unban(user, `${interaction.user.tag}: ${reason ?? "No reason given"}`);
    const c = await createCase(ctx.db, { guildId: interaction.guildId, type: "unban", moderatorId: interaction.user.id, userId: user.id, reason });
    await finish(interaction, ctx, c, user, `Unbanned **${user.tag}**.`);
  },
};

export const kick: Command = {
  category: "Moderation",
  data: base("kick", "Remove a member (they can rejoin with an invite).", PermissionFlagsBits.KickMembers)
    .addUserOption((o) => o.setName("member").setDescription("Who to kick").setRequired(true))
    .addStringOption(reasonOption()),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    const reason = interaction.options.getString("reason");
    const member = await targetMember(interaction, user);
    if (!member) return replyError(interaction, "That user isn't in the server.");
    const problem = checkHierarchy(interaction.guild, interaction.member, member);
    if (problem) return replyError(interaction, problem);
    if (!member.kickable) return replyError(interaction, "I can't kick that member. Check my role and permissions.");
    await notify(user, `You were kicked from **${interaction.guild.name}**.${reason ? ` Reason: ${reason}` : ""}`);
    await member.kick(`${interaction.user.tag}: ${reason ?? "No reason given"}`);
    const c = await createCase(ctx.db, { guildId: interaction.guildId, type: "kick", moderatorId: interaction.user.id, userId: user.id, reason });
    await finish(interaction, ctx, c, user, `Kicked **${user.tag}**.`);
    await noteDestructive(ctx, interaction.guild, interaction.user.id, "kick");
  },
};

// ── Timeouts ──

export const timeout: Command = {
  category: "Moderation",
  data: base("timeout", "Stop a member from chatting for a while.", PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName("member").setDescription("Who to time out").setRequired(true))
    .addStringOption((o) => o.setName("duration").setDescription("e.g. 10m, 2h, 1d (max 28d)").setRequired(true))
    .addStringOption(reasonOption()),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    const reason = interaction.options.getString("reason");
    const seconds = parseDuration(interaction.options.getString("duration", true));
    if (!seconds) return replyError(interaction, "Write the duration like `10m`, `2h` or `1d`.");
    if (seconds > MAX_TIMEOUT_SECONDS) return replyError(interaction, "Discord allows timeouts of up to 28 days.");
    const member = await targetMember(interaction, user);
    if (!member) return replyError(interaction, "That user isn't in the server.");
    const problem = checkHierarchy(interaction.guild, interaction.member, member);
    if (problem) return replyError(interaction, problem);
    if (!member.moderatable) return replyError(interaction, "I can't time out that member. Check my role and permissions.");
    await member.timeout(seconds * 1000, `${interaction.user.tag}: ${reason ?? "No reason given"}`);
    await notify(user, `You were timed out in **${interaction.guild.name}** for ${formatDuration(seconds)}.${reason ? ` Reason: ${reason}` : ""}`);
    const c = await createCase(ctx.db, {
      guildId: interaction.guildId,
      type: "timeout",
      moderatorId: interaction.user.id,
      userId: user.id,
      reason,
      durationSeconds: seconds,
    });
    await finish(interaction, ctx, c, user, `Timed out **${user.tag}** for ${formatDuration(seconds)}.`);
  },
};

export const untimeout: Command = {
  category: "Moderation",
  data: base("untimeout", "End a member's timeout early.", PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName("member").setDescription("Member").setRequired(true))
    .addStringOption(reasonOption()),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    const reason = interaction.options.getString("reason");
    const member = await targetMember(interaction, user);
    if (!member) return replyError(interaction, "That user isn't in the server.");
    if (!member.isCommunicationDisabled()) return replyError(interaction, `${user} isn't timed out.`);
    await member.timeout(null, `${interaction.user.tag}: ${reason ?? "No reason given"}`);
    const c = await createCase(ctx.db, { guildId: interaction.guildId, type: "untimeout", moderatorId: interaction.user.id, userId: user.id, reason });
    await finish(interaction, ctx, c, user, `Ended **${user.tag}**'s timeout.`);
  },
};

// ── Warnings ──

export const warn: Command = {
  category: "Moderation",
  data: base("warn", "Give a member a warning.", PermissionFlagsBits.ModerateMembers)
    .addUserOption((o) => o.setName("member").setDescription("Who to warn").setRequired(true))
    .addStringOption(reasonOption(true)),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    if (user.bot) return replyError(interaction, "You can't warn a bot.");
    const reason = interaction.options.getString("reason", true);
    const c = await createCase(ctx.db, { guildId: interaction.guildId, type: "warn", moderatorId: interaction.user.id, userId: user.id, reason });
    const total = (await activeWarnings(ctx.db, interaction.guildId, user.id)).length;
    await notify(user, `You got a warning in **${interaction.guild.name}**: ${reason}`);
    await finish(interaction, ctx, c, user, `Warned **${user.tag}**. They now have ${total} warning${total === 1 ? "" : "s"}.`);
  },
};

export const warnings: Command = {
  category: "Moderation",
  data: base("warnings", "See a member's warnings.", PermissionFlagsBits.ModerateMembers).addUserOption((o) =>
    o.setName("member").setDescription("Member").setRequired(true),
  ),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    const list = await activeWarnings(ctx.db, interaction.guildId, user.id);
    if (list.length === 0) return replyOk(interaction, `${user} has no warnings.`);
    const embed = new EmbedBuilder()
      .setColor(colors.warn)
      .setTitle(`${user.tag} · ${list.length} warning${list.length === 1 ? "" : "s"}`)
      .setDescription(
        list
          .slice(0, 15)
          .map((w) => `**#${w.caseNumber}** <t:${Math.floor(w.createdAt.getTime() / 1000)}:d> by <@${w.moderatorId}>: ${w.reason ?? "No reason"}`)
          .join("\n"),
      );
    await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  },
};

export const clearwarnings: Command = {
  category: "Moderation",
  data: base("clearwarnings", "Clear all of a member's warnings.", PermissionFlagsBits.ModerateMembers).addUserOption((o) =>
    o.setName("member").setDescription("Member").setRequired(true),
  ),
  async execute(interaction, ctx) {
    const user = interaction.options.getUser("member", true);
    await clearWarnings(ctx.db, interaction.guildId, user.id);
    await replyOk(interaction, `Cleared ${user}'s warnings. Their cases stay in the mod log.`);
  },
};

// ── Channel tools ──

export const purge: Command = {
  category: "Moderation",
  data: base("purge", "Delete recent messages in this channel.", PermissionFlagsBits.ManageMessages)
    .addIntegerOption((o) => o.setName("amount").setDescription("How many (1-100)").setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName("member").setDescription("Only delete this member's messages")),
  async execute(interaction, ctx) {
    const channel = interaction.channel;
    if (!channel || channel.type === ChannelType.GuildVoice || !("bulkDelete" in channel)) {
      return replyError(interaction, "Use this in a text channel.");
    }
    const amount = interaction.options.getInteger("amount", true);
    const user = interaction.options.getUser("member");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const fetched = await channel.messages.fetch({ limit: 100 });
    const targets = [...fetched.values()].filter((m) => !user || m.author.id === user.id).slice(0, amount);
    const deleted = await channel.bulkDelete(targets, true);
    const skipped = targets.length - deleted.size;
    const c = await createCase(ctx.db, {
      guildId: interaction.guildId,
      type: "purge",
      moderatorId: interaction.user.id,
      userId: user?.id ?? null,
      channelId: channel.id,
      reason: `${deleted.size} message${deleted.size === 1 ? "" : "s"}${user ? ` from ${user.tag}` : ""}`,
    });
    await interaction.editReply({
      embeds: [
        okEmbed(
          `Deleted ${deleted.size} message${deleted.size === 1 ? "" : "s"}.` +
            (skipped > 0 ? ` ${skipped} were older than 14 days, which Discord doesn't let bots bulk-delete.` : ""),
        ),
      ],
    });
    await postCase(ctx, interaction.guild, c, user);
  },
};

export const slowmode: Command = {
  category: "Moderation",
  data: base("slowmode", "Set how long members wait between messages.", PermissionFlagsBits.ManageChannels)
    .addIntegerOption((o) => o.setName("seconds").setDescription("0 turns it off (max 21600)").setRequired(true).setMinValue(0).setMaxValue(21_600))
    .addChannelOption((o) => o.setName("channel").setDescription("Defaults to this channel").addChannelTypes(ChannelType.GuildText)),
  async execute(interaction) {
    const channel = (interaction.options.getChannel("channel") ?? interaction.channel) as GuildTextBasedChannel | null;
    if (!channel || !("setRateLimitPerUser" in channel)) return replyError(interaction, "Pick a text channel.");
    const seconds = interaction.options.getInteger("seconds", true);
    await channel.setRateLimitPerUser(seconds, `Slowmode by ${interaction.user.tag}`);
    await replyOk(interaction, seconds === 0 ? `Slowmode is off in ${channel}.` : `Slowmode in ${channel} is now ${formatDuration(seconds)}.`);
  },
};

function lockCommand(lock: boolean): Command {
  return {
    category: "Moderation",
    data: base(lock ? "lock" : "unlock", lock ? "Stop everyone from sending messages in a channel." : "Let everyone talk in a locked channel again.", PermissionFlagsBits.ManageChannels)
      .addChannelOption((o) => o.setName("channel").setDescription("Defaults to this channel").addChannelTypes(ChannelType.GuildText))
      .addStringOption(reasonOption()),
    async execute(interaction, ctx) {
      const channel = (interaction.options.getChannel("channel") ?? interaction.channel) as GuildTextBasedChannel | null;
      if (!channel || !("permissionOverwrites" in channel)) return replyError(interaction, "Pick a text channel.");
      const reason = interaction.options.getString("reason");
      await channel.permissionOverwrites.edit(
        interaction.guild.roles.everyone,
        { SendMessages: lock ? false : null, SendMessagesInThreads: lock ? false : null },
        { reason: `${interaction.user.tag}: ${reason ?? (lock ? "lock" : "unlock")}` },
      );
      const c = await createCase(ctx.db, {
        guildId: interaction.guildId,
        type: lock ? "lock" : "unlock",
        moderatorId: interaction.user.id,
        channelId: channel.id,
        reason,
      });
      await finish(interaction, ctx, c, null, lock ? `🔒 Locked ${channel}.` : `🔓 Unlocked ${channel}.`);
    },
  };
}

export const lock = lockCommand(true);
export const unlock = lockCommand(false);
