import { loadEnv } from "./env";
import { registerCommands } from "./register-commands";

const env = loadEnv();
const n = await registerCommands(env.token, env.clientId, env.devGuildId);
console.log(`Registered ${n} slash commands ${env.devGuildId ? `in server ${env.devGuildId}` : "globally"}.`);
