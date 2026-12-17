import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { addReactionRole, listReactionRoles, removeReactionRole, renderTemplate } from "@arabyte/core";
import { colors } from "../lib/brand";
import { fetchAvatar, renderWelcomeCard } from "../lib/cards";
import { displayEmoji, parseEmoji, parseMessageLink } from "../lib/emoji";
import { replyError, replyOk } from "../lib/embeds";
import type { Command } from "./types";

export const reactionrole: Command = {
  category: "Setup",
  data: new SlashCommandBuilder()
    .setName("reactionrole")
    .setDescription("Give a role to members who react to a message.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Link an emoji on a message to a role.")
        .addStringOption((o) => o.setName("message_link").setDescription("Right-click the message → Copy Message Link").setRequired(true))
        .addStringOption((o) => o.setName("emoji").setDescription("The emoji members react with").setRequired(true))
        .addRoleOption((o) => o.setName("role").setDescription("Role to give").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("remove")
        .setDescription("Remove a reaction role by its ID (see /reactionrole list).")
        .addIntegerOption((o) => o.setName("id").setDescription("Reaction role ID").setRequired(true)),
    )
    .addSubcommand((s) => s.setName("list").setDescription("List this server's reaction roles.")),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();

    if (sub === "list") {
      const rows = await listReactionRoles(ctx.db, interaction.guildId);
      if (rows.length === 0) return replyOk(interaction, "No reaction roles yet. Add one with `/reactionrole add`.");
      const embed = new EmbedBuilder()
        .setColor(colors.accent)
        .setTitle("Reaction roles")
        .setDescription(
          rows
            .slice(0, 25)
            .map((r) => `\`${r.id}\` ${displayEmoji(r.emoji)} → <@&${r.roleId}> · [message](https://discord.com/channels/${r.guildId}/${r.channelId}/${r.messageId})`)
            .join("\n"),
        );
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      return;
    }

    if (sub === "remove") {
      const removed = await removeReactionRole(ctx.db, interaction.guildId, interaction.options.getInteger("id", true));
      if (!removed) return replyError(interaction, "No reaction role with that ID.");
      return replyOk(interaction, `Removed ${displayEmoji(removed.emoji)} → <@&${removed.roleId}>.`);
    }

    // add
    const link = parseMessageLink(interaction.options.getString("message_link", true));
    if (!link || link.guildId !== interaction.guildId) return replyError(interaction, "Paste a message link from this server.");
    const emoji = parseEmoji(interaction.options.getString("emoji", true));
    if (!emoji) return replyError(interaction, "That doesn't look like an emoji.");
    const role = interaction.options.getRole("role", true);
    const me = interaction.guild.members.me;
    if (role.managed || role.id === interaction.guildId) return replyError(interaction, "Pick a normal role, not a bot or @everyone role.");
    if (!me || me.roles.highest.comparePositionTo(role) <= 0) {
      return replyError(interaction, `My role must be above ${role} to hand it out. Move it up in Server Settings → Roles.`);
    }
    const channel = await interaction.guild.channels.fetch(link.channelId).catch(() => null);
    if (!channel?.isTextBased()) return replyError(interaction, "I can't see that channel.");
    const message = await channel.messages.fetch(link.messageId).catch(() => null);
    if (!message) return replyError(interaction, "I couldn't find that message.");
    try {
      await message.react(emoji.react);
    } catch {
      return replyError(interaction, "I couldn't react with that emoji. Custom emojis must be from a server I'm in.");
    }
    await addReactionRole(ctx.db, {
      guildId: interaction.guildId,
      channelId: link.channelId,
      messageId: link.messageId,
      emoji: emoji.key,
      roleId: role.id,
    });
    await replyOk(interaction, `Done: reacting with ${displayEmoji(emoji.key)} on [that message](${message.url}) gives ${role}.`);
  },
};

export const welcome: Command = {
  category: "Setup",
  data: new SlashCommandBuilder()
    .setName("welcome")
    .setDescription("Preview the welcome message with yourself as the new member.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  async execute(interaction, ctx) {
    const settings = await ctx.settings.get(interaction.guildId);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const member = interaction.member;
    const content = renderTemplate(settings.welcomeMessage, {
      user: member.toString(),
      username: member.displayName,
      server: interaction.guild.name,
      count: interaction.guild.memberCount,
    });
    const files = settings.welcomeCard
      ? [
          new AttachmentBuilder(
            await renderWelcomeCard({
              displayName: member.displayName,
              serverName: interaction.guild.name,
              memberCount: interaction.guild.memberCount,
              avatar: await fetchAvatar(member.displayAvatarURL({ extension: "png", size: 256 })),
              accent: settings.accentColor,
            }),
            { name: "welcome.png" },
          ),
        ]
      : [];
    const status = settings.welcomeEnabled
      ? settings.welcomeChannelId
        ? `Welcome messages are **on** in <#${settings.welcomeChannelId}>.`
        : "Welcome messages are on, but no channel is set. Pick one in the dashboard."
      : "Welcome messages are **off**. Turn them on in the dashboard.";
    await interaction.editReply({ content: `${status}\n\n${content}`, files });
  },
};
