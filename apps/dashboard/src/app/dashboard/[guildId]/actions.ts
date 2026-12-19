"use server";

import { redirect } from "next/navigation";
import {
  addReactionRole,
  addReward,
  createGiveaway,
  createPanel,
  deletePanel,
  endGiveawayNow,
  MAX_GIVEAWAY_SECONDS,
  MAX_GIVEAWAY_WINNERS,
  MIN_GIVEAWAY_SECONDS,
  NUKE_ACTIONS,
  parseDuration,
  PROTECTION_ACTIONS,
  removeReactionRole,
  removeReward,
  repostPanel,
  requestCancelGiveaway,
  saveSettings,
  updatePanel,
  type PanelInput,
  type SettingsPatch,
} from "@arabyte/core";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import {
  addBotReaction,
  assignableRoles,
  categoryChannels,
  ChannelType,
  deleteMessage,
  forget,
  getGuildChannels,
  getGuildRoles,
  getMessage,
  textChannels,
} from "@/lib/discord";

const MAX_MESSAGE = 1500;

// ── Helpers ──

function back(guildId: string, page: string, result: { saved?: true | string; error?: string }): never {
  const q = result.error ? `?error=${encodeURIComponent(result.error)}` : `?saved=${result.saved === true || !result.saved ? "1" : result.saved}`;
  redirect(`/dashboard/${guildId}/${page}${q}`);
}

const on = (form: FormData, name: string) => form.get(name) === "on";
const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

/** Loads the server's channels and roles so every ID a form sends can be checked against them. */
async function guildData(guildId: string) {
  forget(`channels:${guildId}`);
  forget(`roles:${guildId}`);
  const [channels, roles] = await Promise.all([getGuildChannels(guildId), getGuildRoles(guildId)]);
  const allText = textChannels(channels, [ChannelType.Text, ChannelType.Announcement, ChannelType.Voice, ChannelType.Forum, ChannelType.Stage]);
  return {
    categoryIds: new Set(categoryChannels(channels).map((c) => c.id)),
    textIds: new Set(textChannels(channels).map((c) => c.id)),
    anyChannelIds: new Set(allText.map((c) => c.id)),
    roleIds: new Set(assignableRoles(roles, guildId).map((r) => r.id)),
  };
}

function channelOrNull(value: string, allowed: Set<string>): string | null {
  return value && allowed.has(value) ? value : null;
}

/** Reads a whole number and checks it's in range; returns null if not. */
function int(form: FormData, name: string, min: number, max: number): number | null {
  const n = Number(text(form, name));
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function oneOf<T extends string>(value: string, options: readonly T[], fallback: T): T {
  return (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

// ── Welcome & farewell ──

export async function saveWelcome(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const welcomeMessage = text(form, "welcomeMessage");
  const farewellMessage = text(form, "farewellMessage");
  const accent = text(form, "accentColor");
  if (welcomeMessage.length > MAX_MESSAGE || farewellMessage.length > MAX_MESSAGE) {
    back(guildId, "welcome", { error: `Messages can be up to ${MAX_MESSAGE} characters.` });
  }
  const patch: SettingsPatch = {
    welcomeEnabled: on(form, "welcomeEnabled"),
    welcomeChannelId: channelOrNull(text(form, "welcomeChannelId"), data.textIds),
    welcomeMessage: welcomeMessage || null,
    welcomeCard: on(form, "welcomeCard"),
    farewellEnabled: on(form, "farewellEnabled"),
    farewellChannelId: channelOrNull(text(form, "farewellChannelId"), data.textIds),
    farewellMessage: farewellMessage || null,
    autoRoleIds: form.getAll("autoRoleIds").map(String).filter((id) => data.roleIds.has(id)),
    accentColor: /^#[0-9a-f]{6}$/i.test(accent) ? accent.toUpperCase() : "#2EE6A8",
  };
  if (patch.welcomeEnabled && !patch.welcomeChannelId) back(guildId, "welcome", { error: "Pick a channel for welcome messages." });
  if (patch.farewellEnabled && !patch.farewellChannelId) back(guildId, "welcome", { error: "Pick a channel for farewell messages." });
  await saveSettings(db(), guildId, patch);
  back(guildId, "welcome", { saved: true });
}

// ── Levels ──

export async function saveLeveling(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const levelUpMessage = text(form, "levelUpMessage");
  const voiceLevelUpMessage = text(form, "voiceLevelUpMessage");
  const multiplier = Number(text(form, "xpMultiplier"));
  if (levelUpMessage.length > MAX_MESSAGE || voiceLevelUpMessage.length > MAX_MESSAGE) back(guildId, "leveling", { error: `Messages can be up to ${MAX_MESSAGE} characters.` });
  if (!Number.isFinite(multiplier) || multiplier < 0 || multiplier > 5) {
    back(guildId, "leveling", { error: "XP multiplier must be between 0 and 5." });
  }
  await saveSettings(db(), guildId, {
    levelingEnabled: on(form, "levelingEnabled"),
    voiceXpEnabled: on(form, "voiceXpEnabled"),
    stackRewards: on(form, "stackRewards"),
    xpMultiplier: Math.round(multiplier * 100) / 100,
    levelUpChannelId: channelOrNull(text(form, "levelUpChannelId"), data.textIds),
    levelUpMessage: levelUpMessage || null,
    voiceLevelUpChannelId: channelOrNull(text(form, "voiceLevelUpChannelId"), data.textIds),
    voiceLevelUpMessage: voiceLevelUpMessage || null,
    noXpChannelIds: form.getAll("noXpChannelIds").map(String).filter((id) => data.anyChannelIds.has(id)),
  });
  back(guildId, "leveling", { saved: true });
}

export async function addRewardAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const level = Number(text(form, "level"));
  const roleId = text(form, "roleId");
  const type = text(form, "type") === "voice" ? "voice" : "chat";
  if (!Number.isInteger(level) || level < 1 || level > 500) back(guildId, "leveling", { error: "Pick a level from 1 to 500." });
  if (!data.roleIds.has(roleId)) back(guildId, "leveling", { error: "Pick a role from the list." });
  await addReward(db(), guildId, type, level, roleId);
  back(guildId, "leveling", { saved: true });
}

export async function removeRewardAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  if (Number.isInteger(id)) await removeReward(db(), guildId, id);
  back(guildId, "leveling", { saved: true });
}

// ── Moderation & logs ──

export async function saveModeration(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  await saveSettings(db(), guildId, {
    modLogChannelId: channelOrNull(text(form, "modLogChannelId"), data.textIds),
    logChannelId: channelOrNull(text(form, "logChannelId"), data.textIds),
  });
  back(guildId, "moderation", { saved: true });
}

// ── Reaction roles ──

function parseEmojiInput(input: string): string | null {
  const custom = input.match(/^<a?:\w{2,32}:(\d{17,20})>$/);
  if (custom) return custom[1]!;
  if (/^\d{17,20}$/.test(input)) return input;
  if (input.length > 0 && input.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(input)) return input;
  return null;
}

export async function addReactionRoleAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const link = text(form, "messageLink").match(/discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})/);
  const emoji = parseEmojiInput(text(form, "emoji"));
  const roleId = text(form, "roleId");
  if (!link || link[1] !== guildId) back(guildId, "reaction-roles", { error: "Paste a message link from this server (right-click the message → Copy Message Link)." });
  if (!emoji) back(guildId, "reaction-roles", { error: "That doesn't look like an emoji. Paste one emoji, or a custom one like <:name:123…>." });
  if (!data.roleIds.has(roleId)) back(guildId, "reaction-roles", { error: "Pick a role from the list." });
  const [, , channelId, messageId] = link!;
  try {
    await getMessage(channelId!, messageId!);
  } catch {
    back(guildId, "reaction-roles", { error: "The bot can't see that message. Check the link and the bot's access to that channel." });
  }
  try {
    await addBotReaction(channelId!, messageId!, emoji!);
  } catch {
    back(guildId, "reaction-roles", { error: "The bot couldn't react with that emoji. Custom emojis must come from a server the bot is in." });
  }
  await addReactionRole(db(), { guildId, channelId: channelId!, messageId: messageId!, emoji: emoji!, roleId });
  back(guildId, "reaction-roles", { saved: true });
}

export async function removeReactionRoleAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  if (Number.isInteger(id)) await removeReactionRole(db(), guildId, id);
  back(guildId, "reaction-roles", { saved: true });
}

// ── Tickets ──

export async function saveTicketSettings(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const maxOpen = int(form, "ticketMaxOpen", 1, 5);
  if (maxOpen === null) back(guildId, "tickets", { error: "Open tickets per member must be from 1 to 5." });
  await saveSettings(db(), guildId, {
    ticketLogChannelId: channelOrNull(text(form, "ticketLogChannelId"), data.textIds),
    ticketMaxOpen: maxOpen!,
    ticketDmTranscript: on(form, "ticketDmTranscript"),
  });
  back(guildId, "tickets", { saved: true });
}

async function readPanel(guildId: string, form: FormData): Promise<PanelInput> {
  const data = await guildData(guildId);
  const title = text(form, "title");
  const description = text(form, "description");
  const buttonLabel = text(form, "buttonLabel");
  const openMessage = text(form, "openMessage");
  const channelId = text(form, "channelId");
  if (!data.textIds.has(channelId)) back(guildId, "tickets", { error: "Pick the channel to post the panel in." });
  if (!title || title.length > 100) back(guildId, "tickets", { error: "The title needs 1 to 100 characters." });
  if (!buttonLabel || buttonLabel.length > 80) back(guildId, "tickets", { error: "The button text needs 1 to 80 characters." });
  if (description.length > 2000) back(guildId, "tickets", { error: "The description can be up to 2000 characters." });
  if (openMessage.length > MAX_MESSAGE) back(guildId, "tickets", { error: `The opening message can be up to ${MAX_MESSAGE} characters.` });
  const staffRoleIds = form.getAll("staffRoleIds").map(String).filter((id) => data.roleIds.has(id));
  return {
    channelId,
    title,
    description: description || null,
    buttonLabel,
    categoryId: channelOrNull(text(form, "categoryId"), data.categoryIds),
    staffRoleIds,
    openMessage: openMessage || null,
  };
}

export async function createPanelAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  await createPanel(db(), guildId, await readPanel(guildId, form));
  back(guildId, "tickets", { saved: "panel" });
}

export async function updatePanelAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  if (!Number.isInteger(id)) back(guildId, "tickets", { error: "That panel doesn't exist." });
  await updatePanel(db(), guildId, id, await readPanel(guildId, form));
  back(guildId, "tickets", { saved: "panel" });
}

export async function repostPanelAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  if (Number.isInteger(id)) await repostPanel(db(), guildId, id);
  back(guildId, "tickets", { saved: "panel" });
}

export async function deletePanelAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  const panel = Number.isInteger(id) ? await deletePanel(db(), guildId, id) : null;
  if (panel?.messageId) await deleteMessage(panel.channelId, panel.messageId).catch(() => undefined);
  back(guildId, "tickets", { saved: "deleted" });
}

// ── Giveaways ──

export async function startGiveawayAction(guildId: string, form: FormData) {
  const { session } = await requireGuild(guildId);
  const data = await guildData(guildId);
  const channelId = text(form, "channelId");
  const prize = text(form, "prize");
  const description = text(form, "description");
  const seconds = parseDuration(text(form, "duration"));
  const winners = int(form, "winners", 1, MAX_GIVEAWAY_WINNERS);
  const minLevelText = text(form, "minLevel");
  const minLevel = minLevelText ? int(form, "minLevel", 0, 500) : 0;
  const minVoiceLevelText = text(form, "minVoiceLevel");
  const minVoiceLevel = minVoiceLevelText ? int(form, "minVoiceLevel", 0, 500) : 0;
  const requiredRoleId = text(form, "requiredRoleId");
  if (!data.textIds.has(channelId)) back(guildId, "giveaways", { error: "Pick the channel to post the giveaway in." });
  if (!prize || prize.length > 200) back(guildId, "giveaways", { error: "The prize needs 1 to 200 characters." });
  if (description.length > 1000) back(guildId, "giveaways", { error: "The description can be up to 1000 characters." });
  if (!seconds || seconds < MIN_GIVEAWAY_SECONDS || seconds > MAX_GIVEAWAY_SECONDS) {
    back(guildId, "giveaways", { error: "Give a duration between 30s and 60d, like 30m, 2h, 1d12h or 1w." });
  }
  if (winners === null) back(guildId, "giveaways", { error: `Winners must be from 1 to ${MAX_GIVEAWAY_WINNERS}.` });
  if (minLevel === null || minVoiceLevel === null) back(guildId, "giveaways", { error: "Minimum levels must be from 0 to 500." });
  if (requiredRoleId && !data.roleIds.has(requiredRoleId)) back(guildId, "giveaways", { error: "Pick a role from the list." });
  await createGiveaway(db(), {
    guildId,
    channelId,
    hostId: session.userId,
    prize,
    description: description || null,
    winnerCount: winners!,
    requiredRoleId: requiredRoleId || null,
    minLevel: minLevel || null,
    minVoiceLevel: minVoiceLevel || null,
    endsAt: new Date(Date.now() + seconds! * 1000),
  });
  back(guildId, "giveaways", { saved: "giveaway" });
}

export async function endGiveawayAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  const ok = Number.isInteger(id) && (await endGiveawayNow(db(), guildId, id));
  back(guildId, "giveaways", ok ? { saved: "ending" } : { error: "That giveaway isn't running anymore." });
}

export async function cancelGiveawayAction(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const id = Number(text(form, "id"));
  const ok = Number.isInteger(id) && (await requestCancelGiveaway(db(), guildId, id));
  back(guildId, "giveaways", ok ? { saved: "cancelled" } : { error: "That giveaway isn't running anymore." });
}

// ── Protection ──

export async function saveProtection(guildId: string, form: FormData) {
  await requireGuild(guildId);
  const data = await guildData(guildId);
  const fields = {
    raidJoinThreshold: int(form, "raidJoinThreshold", 3, 100),
    raidJoinWindowSeconds: int(form, "raidJoinWindowSeconds", 3, 120),
    raidModeMinutes: int(form, "raidModeMinutes", 1, 1440),
    minAccountAgeDays: int(form, "minAccountAgeDays", 0, 365),
    nukeThreshold: int(form, "nukeThreshold", 2, 50),
    nukeWindowSeconds: int(form, "nukeWindowSeconds", 10, 3600),
  };
  const limits: Record<keyof typeof fields, string> = {
    raidJoinThreshold: "Joins that count as a raid must be from 3 to 100.",
    raidJoinWindowSeconds: "The raid time window must be from 3 to 120 seconds.",
    raidModeMinutes: "Raid mode can last from 1 to 1440 minutes (24 hours).",
    minAccountAgeDays: "Minimum account age must be from 0 to 365 days.",
    nukeThreshold: "The anti-nuke limit must be from 2 to 50 actions.",
    nukeWindowSeconds: "The anti-nuke time window must be from 10 to 3600 seconds.",
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value === null) back(guildId, "protection", { error: limits[key as keyof typeof fields] });
  }
  const alertRole = text(form, "protectionAlertRoleId");
  await saveSettings(db(), guildId, {
    antiRaidEnabled: on(form, "antiRaidEnabled"),
    raidJoinThreshold: fields.raidJoinThreshold!,
    raidJoinWindowSeconds: fields.raidJoinWindowSeconds!,
    raidAction: oneOf(text(form, "raidAction"), PROTECTION_ACTIONS, "kick"),
    raidModeMinutes: fields.raidModeMinutes!,
    raidPauseInvites: on(form, "raidPauseInvites"),
    minAccountAgeDays: fields.minAccountAgeDays!,
    accountAgeAction: oneOf(text(form, "accountAgeAction"), ["kick", "timeout"] as const, "kick"),
    antiNukeEnabled: on(form, "antiNukeEnabled"),
    nukeThreshold: fields.nukeThreshold!,
    nukeWindowSeconds: fields.nukeWindowSeconds!,
    nukeAction: oneOf(text(form, "nukeAction"), NUKE_ACTIONS, "strip"),
    antiBotAdd: on(form, "antiBotAdd"),
    trustedRoleIds: form.getAll("trustedRoleIds").map(String).filter((id) => data.roleIds.has(id)),
    protectionLogChannelId: channelOrNull(text(form, "protectionLogChannelId"), data.textIds),
    protectionAlertRoleId: alertRole && data.roleIds.has(alertRole) ? alertRole : null,
  });
  back(guildId, "protection", { saved: true });
}
