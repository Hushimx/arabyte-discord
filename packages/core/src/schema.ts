import { sql } from "drizzle-orm";
import {
  boolean,
  float,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

const snowflake = (name: string) => varchar(name, { length: 20 });

/** What raid protection does to members who join during a raid. */
export const PROTECTION_ACTIONS = ["kick", "timeout", "none"] as const;
export type ProtectionAction = (typeof PROTECTION_ACTIONS)[number];
/** What anti-nuke does to someone who goes over the limit. "strip" removes their roles. */
export const NUKE_ACTIONS = ["strip", "kick", "ban"] as const;
export type NukeAction = (typeof NUKE_ACTIONS)[number];

/** Members have two separate levels: one from chatting and one from time in voice. */
export const LEVEL_TYPES = ["chat", "voice"] as const;
export type LevelType = (typeof LEVEL_TYPES)[number];

/** One row per server. Missing columns fall back to DEFAULT_SETTINGS in settings.ts. */
export const guildSettings = mysqlTable("guild_settings", {
  guildId: snowflake("guild_id").primaryKey(),

  // Welcome & farewell
  welcomeEnabled: boolean("welcome_enabled").notNull().default(false),
  welcomeChannelId: snowflake("welcome_channel_id"),
  welcomeMessage: text("welcome_message"),
  welcomeCard: boolean("welcome_card").notNull().default(true),
  farewellEnabled: boolean("farewell_enabled").notNull().default(false),
  farewellChannelId: snowflake("farewell_channel_id"),
  farewellMessage: text("farewell_message"),
  autoRoleIds: json("auto_role_ids").$type<string[]>(),

  // Leveling
  levelingEnabled: boolean("leveling_enabled").notNull().default(true),
  levelUpChannelId: snowflake("level_up_channel_id"),
  levelUpMessage: text("level_up_message"),
  // Voice level-ups: their own message, and a channel (null = the chat level-up channel).
  voiceLevelUpChannelId: snowflake("voice_level_up_channel_id"),
  voiceLevelUpMessage: text("voice_level_up_message"),
  xpMultiplier: float("xp_multiplier").notNull().default(1),
  voiceXpEnabled: boolean("voice_xp_enabled").notNull().default(true),
  noXpChannelIds: json("no_xp_channel_ids").$type<string[]>(),
  stackRewards: boolean("stack_rewards").notNull().default(true),

  // Moderation & logs
  modLogChannelId: snowflake("mod_log_channel_id"),
  logChannelId: snowflake("log_channel_id"),

  // Look of the welcome and rank cards
  accentColor: varchar("accent_color", { length: 7 }).notNull().default("#2EE6A8"),

  // Tickets
  ticketLogChannelId: snowflake("ticket_log_channel_id"),
  ticketMaxOpen: int("ticket_max_open").notNull().default(1),
  ticketDmTranscript: boolean("ticket_dm_transcript").notNull().default(true),

  // Protection: raids
  antiRaidEnabled: boolean("anti_raid_enabled").notNull().default(false),
  raidJoinThreshold: int("raid_join_threshold").notNull().default(10),
  raidJoinWindowSeconds: int("raid_join_window_seconds").notNull().default(10),
  raidAction: mysqlEnum("raid_action", PROTECTION_ACTIONS).notNull().default("kick"),
  raidModeMinutes: int("raid_mode_minutes").notNull().default(15),
  raidPauseInvites: boolean("raid_pause_invites").notNull().default(true),
  // Protection: new accounts (0 days = off)
  minAccountAgeDays: int("min_account_age_days").notNull().default(0),
  accountAgeAction: mysqlEnum("account_age_action", ["kick", "timeout"]).notNull().default("kick"),
  // Protection: people (or bots) wrecking the server
  antiNukeEnabled: boolean("anti_nuke_enabled").notNull().default(false),
  nukeThreshold: int("nuke_threshold").notNull().default(5),
  nukeWindowSeconds: int("nuke_window_seconds").notNull().default(60),
  nukeAction: mysqlEnum("nuke_action", NUKE_ACTIONS).notNull().default("strip"),
  antiBotAdd: boolean("anti_bot_add").notNull().default(false),
  trustedRoleIds: json("trusted_role_ids").$type<string[]>(),
  protectionLogChannelId: snowflake("protection_log_channel_id"),
  protectionAlertRoleId: snowflake("protection_alert_role_id"),

  updatedAt: timestamp("updated_at").notNull().defaultNow().onUpdateNow(),
});

export const memberLevels = mysqlTable(
  "member_levels",
  {
    guildId: snowflake("guild_id").notNull(),
    userId: snowflake("user_id").notNull(),
    /** Chat XP and level, from messages. */
    chatXp: int("chat_xp").notNull().default(0),
    chatLevel: int("chat_level").notNull().default(0),
    /** Voice XP and level, from minutes in voice. */
    voiceXp: int("voice_xp").notNull().default(0),
    voiceLevel: int("voice_level").notNull().default(0),
    messages: int("messages").notNull().default(0),
    voiceMinutes: int("voice_minutes").notNull().default(0),
    lastMessageXpAt: timestamp("last_message_xp_at"),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("member_levels_guild_chat_xp_idx").on(t.guildId, t.chatXp),
    index("member_levels_guild_voice_xp_idx").on(t.guildId, t.voiceXp),
  ],
);

export const levelRewards = mysqlTable(
  "level_rewards",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    /** Which level earns the role: chat or voice. */
    type: mysqlEnum("type", LEVEL_TYPES).notNull().default("chat"),
    level: int("level").notNull(),
    roleId: snowflake("role_id").notNull(),
  },
  (t) => [uniqueIndex("level_rewards_unique").on(t.guildId, t.type, t.level, t.roleId)],
);

export const CASE_TYPES = [
  "ban",
  "unban",
  "kick",
  "timeout",
  "untimeout",
  "warn",
  "purge",
  "lock",
  "unlock",
] as const;
export type CaseType = (typeof CASE_TYPES)[number];

export const modCases = mysqlTable(
  "mod_cases",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    caseNumber: int("case_number").notNull(),
    type: mysqlEnum("type", CASE_TYPES).notNull(),
    userId: snowflake("user_id"),
    channelId: snowflake("channel_id"),
    moderatorId: snowflake("moderator_id").notNull(),
    reason: varchar("reason", { length: 512 }),
    durationSeconds: int("duration_seconds"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mod_cases_number_unique").on(t.guildId, t.caseNumber),
    index("mod_cases_user_idx").on(t.guildId, t.userId),
  ],
);

export const reactionRoles = mysqlTable(
  "reaction_roles",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    channelId: snowflake("channel_id").notNull(),
    messageId: snowflake("message_id").notNull(),
    /** A unicode emoji, or the ID of a custom emoji. */
    emoji: varchar("emoji", { length: 100 }).notNull(),
    roleId: snowflake("role_id").notNull(),
  },
  (t) => [
    uniqueIndex("reaction_roles_unique").on(t.messageId, t.emoji),
    index("reaction_roles_guild_idx").on(t.guildId),
  ],
);

// ── Tickets ──

/** A message with an "Open ticket" button. The bot posts it when messageId is null and edits it when updatedAt is newer than syncedAt. */
export const ticketPanels = mysqlTable(
  "ticket_panels",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    channelId: snowflake("channel_id").notNull(),
    messageId: snowflake("message_id"),
    title: varchar("title", { length: 100 }).notNull(),
    description: text("description"),
    buttonLabel: varchar("button_label", { length: 80 }).notNull(),
    /** Category new ticket channels go in. Null puts them at the top of the channel list. */
    categoryId: snowflake("category_id"),
    staffRoleIds: json("staff_role_ids").$type<string[]>(),
    openMessage: text("open_message"),
    // Millisecond precision so an edit right after a sync still counts as newer.
    updatedAt: timestamp("updated_at", { fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    /** The updatedAt the posted message matches. */
    syncedAt: timestamp("synced_at", { fsp: 3 }),
  },
  (t) => [index("ticket_panels_guild_idx").on(t.guildId)],
);

export const TICKET_STATUSES = ["open", "closed", "deleted"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const tickets = mysqlTable(
  "tickets",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    number: int("number").notNull(),
    panelId: int("panel_id", { unsigned: true }),
    /** Null for a moment while the channel is being created. */
    channelId: snowflake("channel_id"),
    ownerId: snowflake("owner_id").notNull(),
    status: mysqlEnum("status", TICKET_STATUSES).notNull().default("open"),
    claimedBy: snowflake("claimed_by"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    closedAt: timestamp("closed_at"),
    closedBy: snowflake("closed_by"),
    closeReason: varchar("close_reason", { length: 512 }),
  },
  (t) => [
    uniqueIndex("tickets_number_unique").on(t.guildId, t.number),
    uniqueIndex("tickets_channel_unique").on(t.channelId),
    index("tickets_owner_idx").on(t.guildId, t.ownerId, t.status),
  ],
);

// ── Giveaways ──

/**
 * running: live (the bot posts it when messageId is null and ends it at endsAt).
 * cancelling: the dashboard asked to cancel; the bot updates the message and sets cancelled.
 */
export const GIVEAWAY_STATUSES = ["running", "ended", "cancelling", "cancelled"] as const;
export type GiveawayStatus = (typeof GIVEAWAY_STATUSES)[number];

export const giveaways = mysqlTable(
  "giveaways",
  {
    id: int("id", { unsigned: true }).autoincrement().primaryKey(),
    guildId: snowflake("guild_id").notNull(),
    channelId: snowflake("channel_id").notNull(),
    messageId: snowflake("message_id"),
    hostId: snowflake("host_id").notNull(),
    prize: varchar("prize", { length: 200 }).notNull(),
    description: text("description"),
    winnerCount: int("winner_count").notNull().default(1),
    requiredRoleId: snowflake("required_role_id"),
    /** Minimum chat level to enter. */
    minLevel: int("min_level"),
    /** Minimum voice level to enter. */
    minVoiceLevel: int("min_voice_level"),
    endsAt: timestamp("ends_at").notNull(),
    status: mysqlEnum("status", GIVEAWAY_STATUSES).notNull().default("running"),
    winnerIds: json("winner_ids").$type<string[]>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("giveaways_guild_idx").on(t.guildId, t.status), index("giveaways_due_idx").on(t.status, t.endsAt)],
);

export const giveawayEntries = mysqlTable(
  "giveaway_entries",
  {
    giveawayId: int("giveaway_id", { unsigned: true }).notNull(),
    userId: snowflake("user_id").notNull(),
    enteredAt: timestamp("entered_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.giveawayId, t.userId] })],
);

export type GuildSettingsRow = typeof guildSettings.$inferSelect;
export type GuildSettingsInsert = typeof guildSettings.$inferInsert;
export type MemberLevelRow = typeof memberLevels.$inferSelect;
export type LevelRewardRow = typeof levelRewards.$inferSelect;
export type ModCaseRow = typeof modCases.$inferSelect;
export type ReactionRoleRow = typeof reactionRoles.$inferSelect;
export type TicketPanelRow = typeof ticketPanels.$inferSelect;
export type TicketRow = typeof tickets.$inferSelect;
export type GiveawayRow = typeof giveaways.$inferSelect;
