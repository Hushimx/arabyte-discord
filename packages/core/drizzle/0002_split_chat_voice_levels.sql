-- Members now have two levels: chat (messages) and voice (minutes in voice).
-- Existing XP is split using what each member already earned in voice: voice XP was
-- 10 per minute, so their voice share is voice_minutes * 10 (capped at their total XP)
-- and the rest came from chatting. Both levels are then recalculated.
ALTER TABLE `member_levels` RENAME COLUMN `xp` TO `chat_xp`;
--> statement-breakpoint
ALTER TABLE `member_levels` RENAME COLUMN `level` TO `chat_level`;
--> statement-breakpoint
ALTER TABLE `member_levels` ADD `voice_xp` int DEFAULT 0 NOT NULL AFTER `chat_level`;
--> statement-breakpoint
ALTER TABLE `member_levels` ADD `voice_level` int DEFAULT 0 NOT NULL AFTER `voice_xp`;
--> statement-breakpoint
UPDATE `member_levels` SET `voice_xp` = LEAST(`chat_xp`, `voice_minutes` * 10);
--> statement-breakpoint
UPDATE `member_levels` SET `chat_xp` = `chat_xp` - `voice_xp`;
--> statement-breakpoint
-- Level n needs 5(n-1)n(2n-1)/6 + 25(n-1)n + 100n total XP (the 5n² + 50n + 100 curve, summed).
-- A member's level is how many of levels 1..1000 their XP covers.
UPDATE `member_levels` SET
  `chat_level` = (
    WITH RECURSIVE `lv` (`n`) AS (SELECT 1 UNION ALL SELECT `n` + 1 FROM `lv` WHERE `n` < 1000)
    SELECT COUNT(*) FROM `lv` WHERE 5 * (`n` - 1) * `n` * (2 * `n` - 1) DIV 6 + 25 * (`n` - 1) * `n` + 100 * `n` <= `member_levels`.`chat_xp`
  ),
  `voice_level` = (
    WITH RECURSIVE `lv` (`n`) AS (SELECT 1 UNION ALL SELECT `n` + 1 FROM `lv` WHERE `n` < 1000)
    SELECT COUNT(*) FROM `lv` WHERE 5 * (`n` - 1) * `n` * (2 * `n` - 1) DIV 6 + 25 * (`n` - 1) * `n` + 100 * `n` <= `member_levels`.`voice_xp`
  );
--> statement-breakpoint
ALTER TABLE `member_levels` RENAME INDEX `member_levels_guild_xp_idx` TO `member_levels_guild_chat_xp_idx`;
--> statement-breakpoint
CREATE INDEX `member_levels_guild_voice_xp_idx` ON `member_levels` (`guild_id`,`voice_xp`);
--> statement-breakpoint
-- Role rewards say which level earns them. Existing rewards become chat rewards.
ALTER TABLE `level_rewards` ADD `type` enum('chat','voice') DEFAULT 'chat' NOT NULL AFTER `guild_id`;
--> statement-breakpoint
ALTER TABLE `level_rewards` DROP INDEX `level_rewards_unique`;
--> statement-breakpoint
ALTER TABLE `level_rewards` ADD CONSTRAINT `level_rewards_unique` UNIQUE(`guild_id`,`type`,`level`,`role_id`);
--> statement-breakpoint
-- Voice level-ups get their own message and channel.
ALTER TABLE `guild_settings` ADD `voice_level_up_channel_id` varchar(20) AFTER `level_up_message`;
--> statement-breakpoint
ALTER TABLE `guild_settings` ADD `voice_level_up_message` text AFTER `voice_level_up_channel_id`;
--> statement-breakpoint
-- Giveaways can require a minimum voice level too (min_level stays the chat level).
ALTER TABLE `giveaways` ADD `min_voice_level` int AFTER `min_level`;
