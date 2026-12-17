CREATE TABLE `giveaway_entries` (
	`giveaway_id` int unsigned NOT NULL,
	`user_id` varchar(20) NOT NULL,
	`entered_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `giveaway_entries_giveaway_id_user_id_pk` PRIMARY KEY(`giveaway_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `giveaways` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`channel_id` varchar(20) NOT NULL,
	`message_id` varchar(20),
	`host_id` varchar(20) NOT NULL,
	`prize` varchar(200) NOT NULL,
	`description` text,
	`winner_count` int NOT NULL DEFAULT 1,
	`required_role_id` varchar(20),
	`min_level` int,
	`ends_at` timestamp NOT NULL,
	`status` enum('running','ended','cancelling','cancelled') NOT NULL DEFAULT 'running',
	`winner_ids` json,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `giveaways_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ticket_panels` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`channel_id` varchar(20) NOT NULL,
	`message_id` varchar(20),
	`title` varchar(100) NOT NULL,
	`description` text,
	`button_label` varchar(80) NOT NULL,
	`category_id` varchar(20),
	`staff_role_ids` json,
	`open_message` text,
	`updated_at` timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`synced_at` timestamp(3),
	CONSTRAINT `ticket_panels_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`number` int NOT NULL,
	`panel_id` int unsigned,
	`channel_id` varchar(20),
	`owner_id` varchar(20) NOT NULL,
	`status` enum('open','closed','deleted') NOT NULL DEFAULT 'open',
	`claimed_by` varchar(20),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`closed_at` timestamp,
	`closed_by` varchar(20),
	`close_reason` varchar(512),
	CONSTRAINT `tickets_id` PRIMARY KEY(`id`),
	CONSTRAINT `tickets_number_unique` UNIQUE(`guild_id`,`number`),
	CONSTRAINT `tickets_channel_unique` UNIQUE(`channel_id`)
);
--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `ticket_log_channel_id` varchar(20);--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `ticket_max_open` int DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `ticket_dm_transcript` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `anti_raid_enabled` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `raid_join_threshold` int DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `raid_join_window_seconds` int DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `raid_action` enum('kick','timeout','none') DEFAULT 'kick' NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `raid_mode_minutes` int DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `raid_pause_invites` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `min_account_age_days` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `account_age_action` enum('kick','timeout') DEFAULT 'kick' NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `anti_nuke_enabled` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `nuke_threshold` int DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `nuke_window_seconds` int DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `nuke_action` enum('strip','kick','ban') DEFAULT 'strip' NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `anti_bot_add` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `trusted_role_ids` json;--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `protection_log_channel_id` varchar(20);--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `protection_alert_role_id` varchar(20);--> statement-breakpoint
CREATE INDEX `giveaways_guild_idx` ON `giveaways` (`guild_id`,`status`);--> statement-breakpoint
CREATE INDEX `giveaways_due_idx` ON `giveaways` (`status`,`ends_at`);--> statement-breakpoint
CREATE INDEX `ticket_panels_guild_idx` ON `ticket_panels` (`guild_id`);--> statement-breakpoint
CREATE INDEX `tickets_owner_idx` ON `tickets` (`guild_id`,`owner_id`,`status`);