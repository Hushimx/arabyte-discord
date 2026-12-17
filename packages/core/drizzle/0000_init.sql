CREATE TABLE `guild_settings` (
	`guild_id` varchar(20) NOT NULL,
	`welcome_enabled` boolean NOT NULL DEFAULT false,
	`welcome_channel_id` varchar(20),
	`welcome_message` text,
	`welcome_card` boolean NOT NULL DEFAULT true,
	`farewell_enabled` boolean NOT NULL DEFAULT false,
	`farewell_channel_id` varchar(20),
	`farewell_message` text,
	`auto_role_ids` json,
	`leveling_enabled` boolean NOT NULL DEFAULT true,
	`level_up_channel_id` varchar(20),
	`level_up_message` text,
	`xp_multiplier` float NOT NULL DEFAULT 1,
	`voice_xp_enabled` boolean NOT NULL DEFAULT true,
	`no_xp_channel_ids` json,
	`stack_rewards` boolean NOT NULL DEFAULT true,
	`mod_log_channel_id` varchar(20),
	`log_channel_id` varchar(20),
	`accent_color` varchar(7) NOT NULL DEFAULT '#2EE6A8',
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `guild_settings_guild_id` PRIMARY KEY(`guild_id`)
);
--> statement-breakpoint
CREATE TABLE `level_rewards` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`level` int NOT NULL,
	`role_id` varchar(20) NOT NULL,
	CONSTRAINT `level_rewards_id` PRIMARY KEY(`id`),
	CONSTRAINT `level_rewards_unique` UNIQUE(`guild_id`,`level`,`role_id`)
);
--> statement-breakpoint
CREATE TABLE `member_levels` (
	`guild_id` varchar(20) NOT NULL,
	`user_id` varchar(20) NOT NULL,
	`xp` int NOT NULL DEFAULT 0,
	`level` int NOT NULL DEFAULT 0,
	`messages` int NOT NULL DEFAULT 0,
	`voice_minutes` int NOT NULL DEFAULT 0,
	`last_message_xp_at` timestamp,
	CONSTRAINT `member_levels_guild_id_user_id_pk` PRIMARY KEY(`guild_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `mod_cases` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`case_number` int NOT NULL,
	`type` enum('ban','unban','kick','timeout','untimeout','warn','purge','lock','unlock') NOT NULL,
	`user_id` varchar(20),
	`channel_id` varchar(20),
	`moderator_id` varchar(20) NOT NULL,
	`reason` varchar(512),
	`duration_seconds` int,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `mod_cases_id` PRIMARY KEY(`id`),
	CONSTRAINT `mod_cases_number_unique` UNIQUE(`guild_id`,`case_number`)
);
--> statement-breakpoint
CREATE TABLE `reaction_roles` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`guild_id` varchar(20) NOT NULL,
	`channel_id` varchar(20) NOT NULL,
	`message_id` varchar(20) NOT NULL,
	`emoji` varchar(100) NOT NULL,
	`role_id` varchar(20) NOT NULL,
	CONSTRAINT `reaction_roles_id` PRIMARY KEY(`id`),
	CONSTRAINT `reaction_roles_unique` UNIQUE(`message_id`,`emoji`)
);
--> statement-breakpoint
CREATE INDEX `member_levels_guild_xp_idx` ON `member_levels` (`guild_id`,`xp`);--> statement-breakpoint
CREATE INDEX `mod_cases_user_idx` ON `mod_cases` (`guild_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `reaction_roles_guild_idx` ON `reaction_roles` (`guild_id`);