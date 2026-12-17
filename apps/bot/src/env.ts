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
}

export function loadEnv(): BotEnv {
  return {
    token: required("DISCORD_TOKEN"),
    clientId: required("DISCORD_CLIENT_ID"),
    devGuildId: process.env.DEV_GUILD_ID?.trim() || undefined,
    databaseUrl: required("DATABASE_URL"),
    dashboardUrl: (process.env.DASHBOARD_URL?.trim() || "http://localhost:3000").replace(/\/$/, ""),
  };
}
