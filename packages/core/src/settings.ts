import { eq } from "drizzle-orm";
import type { Db } from "./db";
import { guildSettings, type GuildSettingsInsert, type GuildSettingsRow, type NukeAction, type ProtectionAction } from "./schema";
import { DEFAULT_FAREWELL_MESSAGE, DEFAULT_LEVEL_UP_MESSAGE, DEFAULT_VOICE_LEVEL_UP_MESSAGE, DEFAULT_WELCOME_MESSAGE } from "./templates";

/** A server's settings with every default filled in. */
export interface Settings {
  guildId: string;
  welcomeEnabled: boolean;
  welcomeChannelId: string | null;
  welcomeMessage: string;
  welcomeCard: boolean;
  farewellEnabled: boolean;
  farewellChannelId: string | null;
  farewellMessage: string;
  autoRoleIds: string[];
  levelingEnabled: boolean;
  levelUpChannelId: string | null;
  levelUpMessage: string;
  /** Where voice level-ups are announced; null means the chat level-up channel. */
  voiceLevelUpChannelId: string | null;
  voiceLevelUpMessage: string;
  xpMultiplier: number;
  voiceXpEnabled: boolean;
  noXpChannelIds: string[];
  stackRewards: boolean;
  modLogChannelId: string | null;
  logChannelId: string | null;
  accentColor: string;
  ticketLogChannelId: string | null;
  ticketMaxOpen: number;
  ticketDmTranscript: boolean;
  antiRaidEnabled: boolean;
  raidJoinThreshold: number;
  raidJoinWindowSeconds: number;
  raidAction: ProtectionAction;
  raidModeMinutes: number;
  raidPauseInvites: boolean;
  minAccountAgeDays: number;
  accountAgeAction: "kick" | "timeout";
  antiNukeEnabled: boolean;
  nukeThreshold: number;
  nukeWindowSeconds: number;
  nukeAction: NukeAction;
  antiBotAdd: boolean;
  trustedRoleIds: string[];
  protectionLogChannelId: string | null;
  protectionAlertRoleId: string | null;
}

export function resolveSettings(guildId: string, row?: GuildSettingsRow | null): Settings {
  return {
    guildId,
    welcomeEnabled: row?.welcomeEnabled ?? false,
    welcomeChannelId: row?.welcomeChannelId ?? null,
    welcomeMessage: row?.welcomeMessage?.trim() || DEFAULT_WELCOME_MESSAGE,
    welcomeCard: row?.welcomeCard ?? true,
    farewellEnabled: row?.farewellEnabled ?? false,
    farewellChannelId: row?.farewellChannelId ?? null,
    farewellMessage: row?.farewellMessage?.trim() || DEFAULT_FAREWELL_MESSAGE,
    autoRoleIds: row?.autoRoleIds ?? [],
    levelingEnabled: row?.levelingEnabled ?? true,
    levelUpChannelId: row?.levelUpChannelId ?? null,
    levelUpMessage: row?.levelUpMessage?.trim() || DEFAULT_LEVEL_UP_MESSAGE,
    voiceLevelUpChannelId: row?.voiceLevelUpChannelId ?? null,
    voiceLevelUpMessage: row?.voiceLevelUpMessage?.trim() || DEFAULT_VOICE_LEVEL_UP_MESSAGE,
    xpMultiplier: row?.xpMultiplier ?? 1,
    voiceXpEnabled: row?.voiceXpEnabled ?? true,
    noXpChannelIds: row?.noXpChannelIds ?? [],
    stackRewards: row?.stackRewards ?? true,
    modLogChannelId: row?.modLogChannelId ?? null,
    logChannelId: row?.logChannelId ?? null,
    accentColor: /^#[0-9a-f]{6}$/i.test(row?.accentColor ?? "") ? row!.accentColor : "#2EE6A8",
    ticketLogChannelId: row?.ticketLogChannelId ?? null,
    ticketMaxOpen: row?.ticketMaxOpen ?? 1,
    ticketDmTranscript: row?.ticketDmTranscript ?? true,
    antiRaidEnabled: row?.antiRaidEnabled ?? false,
    raidJoinThreshold: row?.raidJoinThreshold ?? 10,
    raidJoinWindowSeconds: row?.raidJoinWindowSeconds ?? 10,
    raidAction: row?.raidAction ?? "kick",
    raidModeMinutes: row?.raidModeMinutes ?? 15,
    raidPauseInvites: row?.raidPauseInvites ?? true,
    minAccountAgeDays: row?.minAccountAgeDays ?? 0,
    accountAgeAction: row?.accountAgeAction ?? "kick",
    antiNukeEnabled: row?.antiNukeEnabled ?? false,
    nukeThreshold: row?.nukeThreshold ?? 5,
    nukeWindowSeconds: row?.nukeWindowSeconds ?? 60,
    nukeAction: row?.nukeAction ?? "strip",
    antiBotAdd: row?.antiBotAdd ?? false,
    trustedRoleIds: row?.trustedRoleIds ?? [],
    protectionLogChannelId: row?.protectionLogChannelId ?? null,
    protectionAlertRoleId: row?.protectionAlertRoleId ?? null,
  };
}

export async function getSettings(db: Db, guildId: string): Promise<Settings> {
  const [row] = await db.select().from(guildSettings).where(eq(guildSettings.guildId, guildId)).limit(1);
  return resolveSettings(guildId, row);
}

export type SettingsPatch = Partial<Omit<GuildSettingsInsert, "guildId" | "updatedAt">>;

export async function saveSettings(db: Db, guildId: string, patch: SettingsPatch): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  await db
    .insert(guildSettings)
    .values({ guildId, ...patch })
    .onDuplicateKeyUpdate({ set: patch });
}
