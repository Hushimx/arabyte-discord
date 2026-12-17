import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

const root = path.join(import.meta.dirname, "../..");

// One .env at the repo root serves the bot and the dashboard.
const rootEnv = path.join(root, ".env");
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  // The Docker image sets NEXT_OUTPUT=standalone to get a self-contained server.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // The monorepo root, so the standalone build includes the shared package.
  outputFileTracingRoot: root,
  transpilePackages: ["@arabyte/core"],
  serverExternalPackages: ["mysql2"],
  poweredByHeader: false,
  images: {
    remotePatterns: [{ protocol: "https", hostname: "cdn.discordapp.com" }],
  },
};

export default config;
