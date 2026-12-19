function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env at the repo root and fill it in.`);
  }
  return value;
}

export interface BotEnv {
  token: string;
  clientId: string;
  devGuildId?: string;
  databaseUrl: string;
  dashboardUrl: string;
  /** Audio server for music (NodeLink, which speaks the Lavalink protocol). Null when LAVALINK_PASSWORD isn't set, which turns music off. */
  lavalink: { host: string; port: number; password: string } | null;
}

export function loadEnv(): BotEnv {
  return {
    token: required("DISCORD_TOKEN"),
    clientId: required("DISCORD_CLIENT_ID"),
    devGuildId: process.env.DEV_GUILD_ID?.trim() || undefined,
    databaseUrl: required("DATABASE_URL"),
    dashboardUrl: (process.env.DASHBOARD_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
    lavalink: loadLavalink(),
  };
}

function loadLavalink(): BotEnv["lavalink"] {
  const password = process.env.LAVALINK_PASSWORD?.trim();
  if (!password) return null;
  const port = Number(process.env.LAVALINK_PORT?.trim() || 2333);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("LAVALINK_PORT must be a port number.");
  return { host: process.env.LAVALINK_HOST?.trim() || "localhost", port, password };
}
