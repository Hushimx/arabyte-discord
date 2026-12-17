import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { replyOk } from "../lib/embeds";
import { endRaidMode, raidModeUntil, startRaidMode } from "../events/protection";
import type { Command } from "./types";

export const raidmode: Command = {
  category: "Protection",
  data: new SlashCommandBuilder()
    .setName("raidmode")
    .setDescription("Turn raid mode on or off by hand.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("on")
        .setDescription("Keep new members out and pause invites for a while.")
        .addIntegerOption((o) => o.setName("minutes").setDescription("How long (default: the dashboard setting)").setMinValue(1).setMaxValue(1440)),
    )
    .addSubcommand((s) => s.setName("off").setDescription("End raid mode and resume invites."))
    .addSubcommand((s) => s.setName("status").setDescription("Is raid mode on?")),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;
    if (sub === "status") {
      const until = raidModeUntil(guild.id);
      return replyOk(interaction, until ? `Raid mode is on until <t:${Math.floor(until / 1000)}:t>.` : "Raid mode is off.");
    }
    if (sub === "off") {
      const ended = await endRaidMode(ctx, guild, `${interaction.user} turned it off`);
      return replyOk(interaction, ended ? "Raid mode is off. Invites are back." : "Raid mode wasn't on.");
    }
    const settings = await ctx.settings.get(guild.id);
    const minutes = interaction.options.getInteger("minutes") ?? settings.raidModeMinutes;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { until, invitesPaused } = await startRaidMode(ctx, guild, minutes, `${interaction.user} turned raid mode on.`);
    return replyOk(
      interaction,
      `Raid mode is on until <t:${Math.floor(until / 1000)}:t>.${invitesPaused ? " Invites are paused." : ""} End it with \`/raidmode off\`.`,
    );
  },
};
