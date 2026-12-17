import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  type GuildTextBasedChannel,
} from "discord.js";
import { getTicketByChannel } from "@arabyte/core";
import { errorEmbed, okEmbed, replyError, replyOk } from "../lib/embeds";
import { claim, closeTicket, deleteTicket, isStaff, openTicket, panelOf, reopenTicket } from "../lib/tickets";
import type { ButtonHandler, Command } from "./types";

const MEMBER_ACCESS = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true };

export const ticket: Command = {
  category: "Tickets",
  data: new SlashCommandBuilder()
    .setName("ticket")
    .setDescription("Manage the ticket you're in.")
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) =>
      s
        .setName("close")
        .setDescription("Close this ticket.")
        .addStringOption((o) => o.setName("reason").setDescription("Why (saved with the ticket)").setMaxLength(500)),
    )
    .addSubcommand((s) => s.setName("claim").setDescription("Take this ticket (staff)."))
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Let another member see this ticket (staff).")
        .addUserOption((o) => o.setName("member").setDescription("Member to add").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("remove")
        .setDescription("Take a member out of this ticket (staff).")
        .addUserOption((o) => o.setName("member").setDescription("Member to remove").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("rename")
        .setDescription("Rename this ticket channel (staff).")
        .addStringOption((o) => o.setName("name").setDescription("New name").setRequired(true).setMaxLength(90)),
    ),
  async execute(interaction, ctx) {
    const channel = interaction.channel;
    const t = channel ? await getTicketByChannel(ctx.db, channel.id) : null;
    if (!channel || !t || t.status === "deleted") return replyError(interaction, "Use this inside a ticket channel.");
    const panel = await panelOf(ctx, t);
    const staff = isStaff(interaction.member, panel);
    const sub = interaction.options.getSubcommand();

    if (sub === "close") {
      if (t.status !== "open") return replyError(interaction, "This ticket is already closed.");
      if (!staff && interaction.user.id !== t.ownerId) return replyError(interaction, "Only the ticket's owner or staff can close it.");
      await interaction.reply({ embeds: [okEmbed("Closing the ticket…")], flags: MessageFlags.Ephemeral });
      await closeTicket(ctx, channel, t, interaction.member, interaction.options.getString("reason"));
      return;
    }

    if (!staff) return replyError(interaction, "Only staff can do that.");

    if (sub === "claim") {
      const problem = await claim(ctx, channel, t, interaction.member);
      return problem ? replyError(interaction, problem) : replyOk(interaction, "You claimed this ticket.");
    }

    if (!("permissionOverwrites" in channel)) return replyError(interaction, "This channel type isn't supported.");

    if (sub === "add") {
      const user = interaction.options.getUser("member", true);
      await channel.permissionOverwrites.edit(user.id, MEMBER_ACCESS, { reason: `Added to ticket by ${interaction.user.tag}` });
      await interaction.reply({ embeds: [okEmbed(`Added ${user} to the ticket.`)], allowedMentions: { parse: [] } });
      return;
    }

    if (sub === "remove") {
      const user = interaction.options.getUser("member", true);
      if (user.id === t.ownerId) return replyError(interaction, "That's the ticket's owner. Close the ticket instead.");
      await channel.permissionOverwrites.delete(user.id, `Removed from ticket by ${interaction.user.tag}`);
      await interaction.reply({ embeds: [okEmbed(`Removed ${user} from the ticket.`)], allowedMentions: { parse: [] } });
      return;
    }

    if (sub === "rename") {
      const name = interaction.options.getString("name", true);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      // Discord allows only 2 renames per channel every 10 minutes, so don't wait in its queue.
      const result = await Promise.race([
        channel.setName(name, `Renamed by ${interaction.user.tag}`).then(() => "ok" as const),
        new Promise<"slow">((r) => setTimeout(() => r("slow"), 8000)),
      ]).catch(() => "failed" as const);
      if (result === "ok") return replyOk(interaction, `Renamed to **#${channel.name}**.`);
      if (result === "slow") return replyOk(interaction, "Discord limits how often a channel can be renamed. The new name will show up in a few minutes.");
      return replyError(interaction, "I couldn't rename the channel.");
    }
  },
};

/** Ticket buttons: open (from a panel), close, close-confirm, claim, reopen, delete. */
export const ticketButtons: ButtonHandler = {
  prefix: "tk",
  async run(interaction, [action, arg], ctx) {
    if (action === "open") {
      const panelId = Number(arg);
      if (!Number.isInteger(panelId)) return;
      await openTicket(interaction, panelId, ctx);
      return;
    }

    const channel = interaction.channel as GuildTextBasedChannel | null;
    const t = channel ? await getTicketByChannel(ctx.db, channel.id) : null;
    if (!channel || !t || t.status === "deleted") return replyError(interaction, "This ticket no longer exists.");
    const panel = await panelOf(ctx, t);
    const staff = isStaff(interaction.member, panel);

    switch (action) {
      case "close": {
        if (t.status !== "open") return replyError(interaction, "This ticket is already closed.");
        if (!staff && interaction.user.id !== t.ownerId) return replyError(interaction, "Only the ticket's owner or staff can close it.");
        await interaction.reply({
          embeds: [okEmbed("Close this ticket? The owner will lose access until staff reopen it.")],
          components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
              new ButtonBuilder().setCustomId("tk:close-confirm").setStyle(ButtonStyle.Danger).setLabel("Close ticket"),
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      case "close-confirm": {
        if (t.status !== "open") {
          await interaction.update({ embeds: [errorEmbed("This ticket is already closed.")], components: [] });
          return;
        }
        if (!staff && interaction.user.id !== t.ownerId) return replyError(interaction, "Only the ticket's owner or staff can close it.");
        await interaction.update({ embeds: [okEmbed("Ticket closed.")], components: [] });
        await closeTicket(ctx, channel, t, interaction.member, null);
        return;
      }
      case "claim": {
        if (!staff) return replyError(interaction, "Only staff can claim tickets.");
        const problem = await claim(ctx, channel, t, interaction.member);
        if (problem) return replyError(interaction, problem);
        await replyOk(interaction, "You claimed this ticket.");
        return;
      }
      case "reopen": {
        if (!staff) return replyError(interaction, "Only staff can reopen tickets.");
        if (t.status !== "closed") return replyError(interaction, "This ticket is already open.");
        await interaction.update({ components: [] });
        await reopenTicket(ctx, channel, t, interaction.member);
        return;
      }
      case "delete": {
        if (!staff) return replyError(interaction, "Only staff can delete tickets.");
        await interaction.update({ components: [] });
        await channel.send({ embeds: [okEmbed("Saving the transcript. This channel will be deleted in 5 seconds.")] });
        await deleteTicket(ctx, channel, t, interaction.member);
        return;
      }
    }
  },
};
