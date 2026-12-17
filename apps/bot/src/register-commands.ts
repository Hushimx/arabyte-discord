import { REST, Routes } from "discord.js";
import { commands } from "./commands";

/** Registers slash commands: instantly in DEV_GUILD_ID if set, otherwise globally. */
export async function registerCommands(token: string, clientId: string, guildId?: string): Promise<number> {
  const body = [...commands.values()].map((c) => c.data.toJSON());
  const rest = new REST().setToken(token);
  const route = guildId ? Routes.applicationGuildCommands(clientId, guildId) : Routes.applicationCommands(clientId);
  await rest.put(route, { body });
  return body.length;
}
