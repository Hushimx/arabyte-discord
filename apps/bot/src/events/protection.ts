import {
  AuditLogEvent,
  EmbedBuilder,
  Events,
  PermissionFlagsBits,
  type Client,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
} from "discord.js";
import type { Settings } from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { textChannel } from "../lib/channels";
import { formatDuration } from "../lib/duration";
import { log } from "../lib/logger";
import { accountAgeTimeoutMs, describeActions, RaidModes, SlidingWindow, type NukeKind } from "../lib/protection";

const joins = new SlidingWindow<string>();
const raids = new RaidModes();
const raidTimers = new Map<string, NodeJS.Timeout>();
const raidStats = new Map<string, { removed: number; invitesPaused: boolean }>();
const nukes = new SlidingWindow<NukeKind>();
const punishedUntil = new Map<string, number>();
/** Members the bot just removed or timed out, so their leave doesn't get a farewell message. */
const screened = new Set<string>();

const RAID_TIMEOUT_MS = 24 * 3_600_000;
const MAX_RAID_MINUTES = 24 * 60; // Discord pauses invites for at most 24 hours

const unix = (ms: number) => Math.floor(ms / 1000);
const key = (guildId: string, userId: string) => `${guildId}:${userId}`;

function markScreened(member: GuildMember): void {
  const k = key(member.guild.id, member.id);
  screened.add(k);
  setTimeout(() => screened.delete(k), 60_000).unref();
}

// ── Alerts ──

async function alert(ctx: BotContext, guild: Guild, embed: EmbedBuilder, ping = true): Promise<void> {
  const settings = await ctx.settings.get(guild.id);
  const channel = await textChannel(guild, settings.protectionLogChannelId ?? settings.modLogChannelId);
  if (!channel) return;
  const role = ping && settings.protectionAlertRoleId && guild.roles.cache.has(settings.protectionAlertRoleId) ? settings.protectionAlertRoleId : null;
  await channel
    .send({ content: role ? `<@&${role}>` : undefined, embeds: [embed.setTimestamp()], allowedMentions: { roles: role ? [role] : [] } })
    .catch((err: Error) => log.warn("Protection alert failed:", err.message));
}

// ── Raid mode ──

export function raidModeUntil(guildId: string): number | null {
  return raids.active(guildId, Date.now());
}

export async function startRaidMode(
  ctx: BotContext,
  guild: Guild,
  minutes: number,
  reason: string,
): Promise<{ until: number; invitesPaused: boolean }> {
  const settings = await ctx.settings.get(guild.id);
  const mins = Math.max(1, Math.min(minutes, MAX_RAID_MINUTES));
  const until = Date.now() + mins * 60_000;
  raids.start(guild.id, until);

  let invitesPaused = false;
  if (settings.raidPauseInvites && guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    try {
      await guild.setIncidentActions({ invitesDisabledUntil: new Date(until) });
      invitesPaused = true;
    } catch (err) {
      log.warn(`Couldn't pause invites in ${guild.name}:`, (err as Error).message);
    }
  }
  raidStats.set(guild.id, { removed: 0, invitesPaused });

  clearTimeout(raidTimers.get(guild.id));
  raidTimers.set(
    guild.id,
    setTimeout(() => void endRaidMode(ctx, guild, "time ran out"), mins * 60_000),
  );

  const what = { kick: "are kicked", timeout: "are timed out for a day", none: "are let in (alerts only)" }[settings.raidAction];
  await alert(
    ctx,
    guild,
    new EmbedBuilder()
      .setColor(colors.danger)
      .setTitle("🚨 Raid mode is on")
      .setDescription(
        [
          reason,
          `Until <t:${unix(until)}:t> (<t:${unix(until)}:R>), new members ${what}. Their welcome and farewell messages are skipped.`,
          invitesPaused
            ? `Invites are paused until <t:${unix(until)}:t>.`
            : settings.raidPauseInvites
              ? "I couldn't pause invites. Give my role the Manage Server permission so I can next time."
              : "",
          "Turn it off early with `/raidmode off`.",
        ]
          .filter(Boolean)
          .join("\n"),
      ),
  );
  return { until, invitesPaused };
}

export async function endRaidMode(ctx: BotContext, guild: Guild, why: string): Promise<boolean> {
  clearTimeout(raidTimers.get(guild.id));
  raidTimers.delete(guild.id);
  const wasOn = raids.stop(guild.id);
  joins.clear(guild.id);
  const stats = raidStats.get(guild.id);
  raidStats.delete(guild.id);
  if (!wasOn && !stats) return false;
  if (stats?.invitesPaused) await guild.setIncidentActions({ invitesDisabledUntil: null }).catch(() => undefined);
  await alert(
    ctx,
    guild,
    new EmbedBuilder()
      .setColor(colors.accent)
      .setTitle("Raid mode is off")
      .setDescription(`Ended because ${why}.${stats ? ` ${stats.removed} member${stats.removed === 1 ? " was" : "s were"} handled during the raid.` : ""}`),
    false,
  );
  return true;
}

async function handleRaider(member: GuildMember, settings: Settings): Promise<void> {
  markScreened(member);
  const stats = raidStats.get(member.guild.id);
  try {
    if (settings.raidAction === "kick" && member.kickable) {
      await member
        .send(`**${member.guild.name}** is getting a lot of joins at once, so new members are kept out for a little while. Please try again later.`)
        .catch(() => undefined);
      await member.kick("Raid protection");
      if (stats) stats.removed++;
    } else if (settings.raidAction === "timeout" && member.moderatable) {
      await member.timeout(RAID_TIMEOUT_MS, "Raid protection");
      if (stats) stats.removed++;
    }
  } catch (err) {
    log.warn(`Raid action failed on ${member.user.tag}:`, (err as Error).message);
  }
}

/**
 * Runs before the welcome message. Returns true when the member was caught by raid or new-account
 * protection, so the welcome (and auto roles) should be skipped.
 */
export async function screenJoin(member: GuildMember, ctx: BotContext): Promise<boolean> {
  if (member.user.bot) return false;
  const settings = await ctx.settings.get(member.guild.id);
  const now = Date.now();
  const guild = member.guild;

  if (settings.antiRaidEnabled) {
    const recent = joins.add(guild.id, member.id, now, settings.raidJoinWindowSeconds * 1000);
    if (raids.active(guild.id, now)) {
      await handleRaider(member, settings);
      return true;
    }
    if (recent.length >= settings.raidJoinThreshold) {
      joins.clear(guild.id); // these joins are dealt with below; don't let them trigger raid mode again later
      await startRaidMode(
        ctx,
        guild,
        settings.raidModeMinutes,
        `**${recent.length} members joined in ${settings.raidJoinWindowSeconds} seconds.**`,
      );
      // Deal with everyone from the burst who is still here.
      for (const id of recent) {
        const m = id === member.id ? member : (guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null)));
        if (m) await handleRaider(m, settings);
      }
      return true;
    }
  } else if (raids.active(guild.id, now)) {
    // Raid mode turned on by hand with /raidmode.
    await handleRaider(member, settings);
    return true;
  }

  if (settings.minAccountAgeDays > 0) {
    const created = member.user.createdTimestamp;
    const oldEnough = created + settings.minAccountAgeDays * 86_400_000;
    if (oldEnough > now) {
      markScreened(member);
      let done = "flagged (I couldn't act: my role is too low)";
      try {
        if (settings.accountAgeAction === "kick" && member.kickable) {
          await member
            .send(
              `Your account is too new to join **${guild.name}**. Accounts must be at least ${settings.minAccountAgeDays} day${settings.minAccountAgeDays === 1 ? "" : "s"} old. You can join after <t:${unix(oldEnough)}:f>.`,
            )
            .catch(() => undefined);
          await member.kick(`Account younger than ${settings.minAccountAgeDays} days`);
          done = "kicked";
        } else if (settings.accountAgeAction === "timeout" && member.moderatable) {
          const ms = accountAgeTimeoutMs(created, settings.minAccountAgeDays, now);
          await member.timeout(ms, `Account younger than ${settings.minAccountAgeDays} days`);
          done = `timed out for ${formatDuration(Math.round(ms / 1000))}`;
        }
      } catch (err) {
        log.warn(`New-account action failed on ${member.user.tag}:`, (err as Error).message);
      }
      await alert(
        ctx,
        guild,
        new EmbedBuilder()
          .setColor(colors.warn)
          .setAuthor({ name: "New account", iconURL: member.displayAvatarURL() })
          .setDescription(`${member} (${member.user.tag}) was ${done}.\nAccount created <t:${unix(created)}:R>; the minimum is ${settings.minAccountAgeDays} days.`),
        false,
      );
      return true;
    }
  }
  return false;
}

/** True when a leave shouldn't get a farewell message (raid mode, or the bot just removed them). */
export function skipFarewell(member: GuildMember | PartialGuildMember): boolean {
  return screened.has(key(member.guild.id, member.id)) || raids.active(member.guild.id, Date.now()) !== null;
}

// ── Anti-nuke ──

const WATCHED: Partial<Record<AuditLogEvent, NukeKind>> = {
  [AuditLogEvent.MemberBanAdd]: "ban",
  [AuditLogEvent.MemberKick]: "kick",
  [AuditLogEvent.ChannelDelete]: "channel delete",
  [AuditLogEvent.RoleDelete]: "role delete",
};

async function isTrusted(guild: Guild, settings: Settings, userId: string, member: GuildMember | null): Promise<boolean> {
  if (userId === guild.ownerId || userId === guild.client.user.id) return true;
  return !!member && settings.trustedRoleIds.some((id) => member.roles.cache.has(id));
}

async function punish(guild: Guild, member: GuildMember | null, userId: string, settings: Settings): Promise<string> {
  const reason = "Anti-nuke: too many destructive actions";
  try {
    if (!member) {
      if (settings.nukeAction === "ban") {
        await guild.bans.create(userId, { reason });
        return "banned (they had already left)";
      }
      return "nothing, because they already left the server";
    }
    // A bot's own role can't be taken away, so bots are always removed.
    if (member.user.bot || settings.nukeAction !== "strip") {
      const ban = settings.nukeAction === "ban";
      if (ban ? !member.bannable : !member.kickable) {
        return `nothing, because their role is above mine (move my role higher, then ${ban ? "ban" : "kick"} them)`;
      }
      if (ban) await member.ban({ reason });
      else await member.kick(reason);
      return ban ? "banned" : "kicked";
    }
    const roles = member.roles.cache.filter((r) => r.id !== guild.id && !r.managed);
    const removable = roles.filter((r) => r.editable);
    if (removable.size) await member.roles.remove([...removable.keys()], reason);
    const stuck = roles.size - removable.size;
    const removed = `removed ${removable.size} role${removable.size === 1 ? "" : "s"}`;
    if (!stuck) return roles.size ? `${removed} (all of them)` : "nothing, because they have no roles to remove";
    return `${removed}; ${stuck} ${stuck === 1 ? "role is" : "roles are"} above my role and stayed (remove ${stuck === 1 ? "it" : "them"} by hand)`;
  } catch (err) {
    log.warn(`Anti-nuke action failed in ${guild.name}:`, (err as Error).message);
    return `nothing, because Discord refused (${(err as Error).message})`;
  }
}

/**
 * Counts a destructive action by a member. Called from the audit log and from the bot's own /ban and /kick,
 * which Discord records under the bot's name.
 */
export async function noteDestructive(ctx: BotContext, guild: Guild, userId: string, kind: NukeKind): Promise<void> {
  const settings = await ctx.settings.get(guild.id);
  if (!settings.antiNukeEnabled) return;
  const member = guild.members.cache.get(userId) ?? (await guild.members.fetch(userId).catch(() => null));
  if (await isTrusted(guild, settings, userId, member)) return;

  const k = key(guild.id, userId);
  const now = Date.now();
  const windowMs = settings.nukeWindowSeconds * 1000;
  const recent = nukes.add(k, kind, now, windowMs);
  if (recent.length < settings.nukeThreshold || (punishedUntil.get(k) ?? 0) > now) return;
  punishedUntil.set(k, now + windowMs);
  nukes.clear(k);

  const result = await punish(guild, member, userId, settings);
  await alert(
    ctx,
    guild,
    new EmbedBuilder()
      .setColor(colors.danger)
      .setTitle("🚨 Anti-nuke")
      .setDescription(
        `<@${userId}> did **${describeActions(recent)}** in under ${settings.nukeWindowSeconds} seconds.\n**What I did:** ${result}.\nCheck the audit log and undo any damage.`,
      ),
  );
}

export function registerProtection(client: Client, ctx: BotContext): void {
  client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
    try {
      const executorId = entry.executorId;
      if (!executorId || executorId === client.user?.id) return;
      const settings = await ctx.settings.get(guild.id);

      if (entry.action === AuditLogEvent.BotAdd) {
        if (!settings.antiBotAdd || !entry.targetId) return;
        const executor = await guild.members.fetch(executorId).catch(() => null);
        if (await isTrusted(guild, settings, executorId, executor)) return;
        const kicked = await guild.members
          .kick(entry.targetId, "Bot added by someone without a trusted role")
          .then(() => true)
          .catch(() => false);
        await alert(
          ctx,
          guild,
          new EmbedBuilder()
            .setColor(colors.danger)
            .setTitle("🚨 Bot added")
            .setDescription(
              `<@${executorId}> added the bot <@${entry.targetId}>. ${kicked ? "I removed it" : "I couldn't remove it (its role is above mine)"}.\nOnly the owner and members with a trusted role can add bots.`,
            ),
        );
        return;
      }

      const kind = WATCHED[entry.action];
      if (kind) await noteDestructive(ctx, guild, executorId, kind);
    } catch (err) {
      log.error("Audit log handler failed:", err);
    }
  });

  // Forget old counters now and then.
  setInterval(() => {
    const now = Date.now();
    joins.sweep(now, 600_000);
    nukes.sweep(now, 600_000);
    for (const [k, until] of punishedUntil) if (until < now) punishedUntil.delete(k);
  }, 300_000).unref();
}
