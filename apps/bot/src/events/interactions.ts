import { Events, MessageFlags, type Client, type Interaction } from "discord.js";
import { buttons, commands } from "../commands";
import type { BotContext } from "../context";
import { errorEmbed } from "../lib/embeds";
import { log } from "../lib/logger";

async function sayError(interaction: Interaction, text: string): Promise<void> {
  if (!interaction.isRepliable()) return;
  const payload = { embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral } as const;
  try {
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
    else await interaction.reply(payload);
  } catch {
    // The interaction expired; nothing more to do.
  }
}

export function registerInteractions(client: Client, ctx: BotContext): void {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.inCachedGuild()) {
      if (interaction.isRepliable()) await interaction.reply({ content: "Use me inside a server.", flags: MessageFlags.Ephemeral }).catch(() => undefined);
      return;
    }

    if (interaction.isAutocomplete()) {
      const command = commands.get(interaction.commandName);
      try {
        await command?.autocomplete?.(interaction, ctx);
      } catch (err) {
        log.warn(`Autocomplete for /${interaction.commandName} failed:`, err);
        await interaction.respond([]).catch(() => undefined);
      }
      return;
    }

    if (interaction.isButton()) {
      const [prefix, ...args] = interaction.customId.split(":");
      const handler = buttons.get(prefix ?? "");
      if (!handler) return;
      try {
        await handler.run(interaction, args, ctx);
      } catch (err) {
        log.error(`Button ${interaction.customId} failed in ${interaction.guild.name}:`, err);
        await sayError(interaction, "Something went wrong. It's been logged.");
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;
    const command = commands.get(interaction.commandName);
    if (!command) return;
    try {
      await command.execute(interaction, ctx);
    } catch (err) {
      log.error(`/${interaction.commandName} failed in ${interaction.guild.name}:`, err);
      await sayError(interaction, "Something went wrong running that command. It's been logged.");
    }
  });
}
