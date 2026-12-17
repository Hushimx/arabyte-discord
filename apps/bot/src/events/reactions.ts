import {
  Events,
  type Client,
  type MessageReaction,
  type PartialMessageReaction,
  type PartialUser,
  type User,
} from "discord.js";
import { findReactionRole } from "@arabyte/core";
import type { BotContext } from "../context";
import { reactionKey } from "../lib/emoji";
import { log } from "../lib/logger";

async function handle(
  ctx: BotContext,
  reaction: MessageReaction | PartialMessageReaction,
  user: User | PartialUser,
  add: boolean,
): Promise<void> {
  if (user.bot) return;
  try {
    if (reaction.partial) reaction = await reaction.fetch();
    const guild = reaction.message.guild;
    if (!guild) return;
    const row = await findReactionRole(ctx.db, reaction.message.id, reactionKey(reaction.emoji));
    if (!row || row.guildId !== guild.id) return;
    const member = await guild.members.fetch(user.id);
    if (add) await member.roles.add(row.roleId, "Reaction role");
    else await member.roles.remove(row.roleId, "Reaction role removed");
  } catch (err) {
    log.warn("Reaction role failed:", (err as Error).message);
  }
}

export function registerReactions(client: Client, ctx: BotContext): void {
  client.on(Events.MessageReactionAdd, (reaction, user) => handle(ctx, reaction, user, true));
  client.on(Events.MessageReactionRemove, (reaction, user) => handle(ctx, reaction, user, false));
}
