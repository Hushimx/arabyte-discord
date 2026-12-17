import { EmbedBuilder, MessageFlags, type RepliableInteraction } from "discord.js";
import { colors } from "./brand";

export function okEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(colors.accent).setDescription(description);
}

export function errorEmbed(description: string): EmbedBuilder {
  return new EmbedBuilder().setColor(colors.danger).setDescription(`✖ ${description}`);
}

/** Sends an ephemeral reply, filling in a deferred reply or following up as needed. */
async function respond(interaction: RepliableInteraction, embed: EmbedBuilder): Promise<void> {
  if (interaction.deferred && !interaction.replied) await interaction.editReply({ embeds: [embed] });
  else if (interaction.replied) await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
  else await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

/** An error only the user sees. */
export async function replyError(interaction: RepliableInteraction, message: string): Promise<void> {
  await respond(interaction, errorEmbed(message));
}

/** A success message only the user sees. */
export async function replyOk(interaction: RepliableInteraction, message: string): Promise<void> {
  await respond(interaction, okEmbed(message));
}
