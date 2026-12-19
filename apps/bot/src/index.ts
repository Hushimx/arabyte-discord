import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ActivityType, Client, Events, GatewayIntentBits, Partials } from "discord.js";
import { createDb } from "@arabyte/core";
import { MIGRATIONS_FOLDER, runMigrations } from "@arabyte/core/migrate";
import { SettingsCache, type BotContext } from "./context";
import { loadEnv } from "./env";
import { registerInteractions } from "./events/interactions";
import { registerMembers } from "./events/members";
import { registerMessages } from "./events/messages";
import { registerProtection } from "./events/protection";
import { registerReactions } from "./events/reactions";
import { registerScheduler } from "./events/scheduler";
import { registerVoice } from "./events/voice";
import { log } from "./lib/logger";
import { createMusic } from "./lib/music";
import { registerCommands } from "./register-commands";

const env = loadEnv();

// ── Database ──
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = [process.env.MIGRATIONS_FOLDER, path.join(here, "drizzle"), MIGRATIONS_FOLDER].find(
  (dir): dir is string => !!dir && existsSync(path.join(dir, "meta", "_journal.json")),
);
if (process.env.SKIP_MIGRATIONS !== "1") {
  if (!migrationsFolder) throw new Error("Couldn't find the database migrations folder. Set MIGRATIONS_FOLDER.");
  await runMigrations(env.databaseUrl, migrationsFolder);
  log.info("Database is up to date.");
}
const { db, pool } = createDb(env.databaseUrl);

// ── Discord ──
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers, // privileged: welcome, auto roles, logs
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent, // privileged: message logs
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildModeration, // audit log events for anti-nuke
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User, Partials.GuildMember],
  allowedMentions: { parse: ["users"], repliedUser: false },
});

const ctx: BotContext = { db, env, settings: new SettingsCache(db), music: createMusic(client, env) };

registerInteractions(client, ctx);
registerMembers(client, ctx);
registerMessages(client, ctx);
registerReactions(client, ctx);
registerVoice(client, ctx);
registerProtection(client, ctx);
registerScheduler(client, ctx);

client.once(Events.ClientReady, async (ready) => {
  log.info(`Logged in as ${ready.user.tag} in ${ready.guilds.cache.size} server(s).`);
  ready.user.setActivity({ name: "/help", type: ActivityType.Listening });
  if (process.env.REGISTER_COMMANDS_ON_START !== "0") {
    try {
      const n = await registerCommands(env.token, env.clientId, env.devGuildId);
      log.info(`Registered ${n} slash commands ${env.devGuildId ? "in the dev server" : "globally"}.`);
    } catch (err) {
      log.error("Registering slash commands failed:", err);
    }
  }
});

client.on(Events.Error, (err) => log.error("Discord client error:", err));
process.on("unhandledRejection", (err) => log.error("Unhandled rejection:", err));

async function shutdown(signal: string) {
  log.info(`${signal} received, shutting down.`);
  await client.destroy();
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await client.login(env.token);
} catch (err) {
  const text = String((err as Error)?.message ?? err);
  if ((err as { code?: string })?.code === "TokenInvalid") {
    log.error("Discord rejected DISCORD_TOKEN. Reset the token in the Developer Portal (Bot tab) and update .env.");
  } else if (/disallowed intents/i.test(text)) {
    log.error(
      "Discord refused the bot's intents. In the Developer Portal → Bot, turn on SERVER MEMBERS INTENT and MESSAGE CONTENT INTENT, then restart.",
    );
  } else {
    log.error("Couldn't log in to Discord:", err);
  }
  await pool.end();
  process.exit(1);
}
