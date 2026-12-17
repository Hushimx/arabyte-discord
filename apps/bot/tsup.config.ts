import { cp } from "node:fs/promises";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/deploy-commands.ts"],
  format: "esm",
  target: "node20",
  platform: "node",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  // The shared package ships TypeScript source, so bundle it into the bot.
  noExternal: ["@arabyte/core"],
  async onSuccess() {
    // Migrations and fonts travel with the build.
    await cp("../../packages/core/drizzle", "dist/drizzle", { recursive: true });
    await cp("assets", "dist/assets", { recursive: true });
  },
});
