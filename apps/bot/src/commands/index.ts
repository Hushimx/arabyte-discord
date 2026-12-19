import { dashboard, makeHelp, ping } from "./general";
import { giveaway, giveawayButtons } from "./giveaways";
import { leaderboard, rank, xp } from "./levels";
import { musicButtons, musicCommands } from "./music";
import { ban, clearwarnings, kick, lock, purge, slowmode, timeout, unban, unlock, untimeout, warn, warnings } from "./moderation";
import { raidmode } from "./protection";
import { reactionrole, welcome } from "./setup";
import { ticket, ticketButtons } from "./tickets";
import type { ButtonHandler, Command } from "./types";

const list: Command[] = [];
const help = makeHelp(() => list);

list.push(
  help,
  ping,
  dashboard,
  ...musicCommands,
  rank,
  leaderboard,
  xp,
  ban,
  unban,
  kick,
  timeout,
  untimeout,
  warn,
  warnings,
  clearwarnings,
  purge,
  slowmode,
  lock,
  unlock,
  ticket,
  giveaway,
  raidmode,
  reactionrole,
  welcome,
);

export const commands: ReadonlyMap<string, Command> = new Map(list.map((c) => [c.data.name, c]));
export const buttons: ReadonlyMap<string, ButtonHandler> = new Map([ticketButtons, giveawayButtons, musicButtons].map((b) => [b.prefix, b]));
export type { ButtonHandler, Command };
