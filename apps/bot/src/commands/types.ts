import type {
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";
import type { BotContext } from "../context";

export interface Command {
  data: { name: string; description: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  /** Shown by /help. */
  category: "General" | "Music" | "Levels" | "Moderation" | "Tickets" | "Giveaways" | "Protection" | "Setup";
  execute(interaction: ChatInputCommandInteraction<"cached">, ctx: BotContext): Promise<void>;
  autocomplete?(interaction: AutocompleteInteraction<"cached">, ctx: BotContext): Promise<void>;
}

/**
 * Handles buttons whose custom ID starts with `prefix:`. The rest of the ID, split on ":", is passed as `args`.
 * Example: "gw:enter:12" goes to the "gw" handler with args ["enter", "12"].
 */
export interface ButtonHandler {
  prefix: string;
  run(interaction: ButtonInteraction<"cached">, args: string[], ctx: BotContext): Promise<void>;
}
