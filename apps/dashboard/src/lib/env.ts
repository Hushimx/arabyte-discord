import "server-only";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. Copy .env.example to .env at the repo root and fill it in.`);
  return value;
}

export const env = {
  get clientId() {
    return required("DISCORD_CLIENT_ID");
  },
  get clientSecret() {
    return required("DISCORD_CLIENT_SECRET");
  },
  get botToken() {
    return required("DISCORD_TOKEN");
  },
  get dashboardUrl() {
    return (process.env.DASHBOARD_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
  },
  get sessionSecret() {
    const secret = required("SESSION_SECRET");
    if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters.");
    return secret;
  },
};
