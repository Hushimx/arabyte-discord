import { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { colors } from "../lib/brand";
import type { Command } from "./types";

export const ping: Command = {
  category: "General",
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check that the bot is awake.")
    .setContexts(InteractionContextType.Guild),
  async execute(interaction) {
    await interaction.reply({
      content: `pong · ${Math.round(interaction.client.ws.ping)}ms`,
      flags: MessageFlags.Ephemeral,
    });
  },
};

export const dashboard: Command = {
  category: "General",
  data: new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("Get the link to the bot's dashboard.")
    .setContexts(InteractionContextType.Guild),
  async execute(interaction, ctx) {
    await interaction.reply({
      content: `Manage the bot here: ${ctx.env.dashboardUrl}/dashboard/${interaction.guildId}`,
      flags: MessageFlags.Ephemeral,
    });
  },
};

/** /help lists every command; it gets the full list after all commands are loaded. */
export function makeHelp(all: () => Command[]): Command {
  return {
    category: "General",
    data: new SlashCommandBuilder()
      .setName("help")
      .setDescription("See what the bot can do.")
      .setContexts(InteractionContextType.Guild),
    async execute(interaction, ctx) {
      const groups = new Map<string, string[]>();
      for (const cmd of all()) {
        const line = `\`/${cmd.data.name}\` ${cmd.data.description}`;
        groups.set(cmd.category, [...(groups.get(cmd.category) ?? []), line]);
      }
      const embed = new EmbedBuilder()
        .setColor(colors.accent)
        .setTitle("Arabyte Bot")
        .setDescription(`Settings live in the dashboard: ${ctx.env.dashboardUrl}`)
        .addFields([...groups].map(([name, lines]) => ({ name, value: lines.join("\n") })));
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    },
  };
}
