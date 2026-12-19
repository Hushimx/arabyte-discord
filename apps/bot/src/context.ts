import { getSettings, type Db, type Settings } from "@arabyte/core";
import type { LavalinkManager } from "lavalink-client";
import type { BotEnv } from "./env";

/** How long the bot trusts its copy of a server's settings. Dashboard edits show up within this time. */
const SETTINGS_TTL_MS = 30_000;

export class SettingsCache {
  private readonly entries = new Map<string, { value: Settings; at: number }>();

  constructor(private readonly db: Db) {}

  async get(guildId: string): Promise<Settings> {
    const hit = this.entries.get(guildId);
    if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.value;
    const value = await getSettings(this.db, guildId);
    this.entries.set(guildId, { value, at: Date.now() });
    return value;
  }

  invalidate(guildId: string): void {
    this.entries.delete(guildId);
  }
}

export interface BotContext {
  db: Db;
  env: BotEnv;
  settings: SettingsCache;
  /** Music player manager. Missing when Lavalink isn't configured. */
  music?: LavalinkManager;
}
