import "server-only";
import { env } from "./env";

// DISCORD_API_BASE exists only so tests can point the dashboard at a fake Discord.
const API = process.env.DISCORD_API_BASE ?? "https://discord.com/api/v10";

// Permission bits we care about
export const PERM = {
  ADMINISTRATOR: 1n << 3n,
  MANAGE_GUILD: 1n << 5n,
} as const;

/** What the bot asks for when it is invited. */
export const BOT_PERMISSIONS = (
  (1n << 1n) | // Kick Members
  (1n << 2n) | // Ban Members
  (1n << 4n) | // Manage Channels (lock, slowmode, ticket channels)
  (1n << 5n) | // Manage Server (pause invites during a raid)
  (1n << 6n) | // Add Reactions
  (1n << 7n) | // View Audit Log
  (1n << 10n) | // View Channels
  (1n << 11n) | // Send Messages
  (1n << 13n) | // Manage Messages (purge)
  (1n << 14n) | // Embed Links
  (1n << 15n) | // Attach Files (welcome and rank cards)
  (1n << 16n) | // Read Message History
  (1n << 18n) | // Use External Emojis
  (1n << 20n) | // Connect (music)
  (1n << 21n) | // Speak (music)
  (1n << 28n) | // Manage Roles (rewards, reaction roles, auto roles, ticket permissions, anti-nuke)
  (1n << 40n) // Moderate Members (timeout)
).toString();

export interface DiscordUser {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
}

export interface PartialGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export interface Channel {
  id: string;
  name: string;
  type: number;
  position: number;
  parent_id: string | null;
}

export interface Role {
  id: string;
  name: string;
  color: number;
  position: number;
  managed: boolean;
}

export const ChannelType = { Text: 0, Voice: 2, Category: 4, Announcement: 5, Stage: 13, Forum: 15 } as const;

export class DiscordError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit & { auth: string }): Promise<T> {
  const { auth, ...rest } = init;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${API}${path}`, {
      ...rest,
      headers: { Authorization: auth, "Content-Type": "application/json", ...(rest.headers ?? {}) },
      cache: "no-store",
    });
    if (res.status === 429) {
      const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.min(5000, (body.retry_after ?? 1) * 1000)));
      continue;
    }
    if (!res.ok) throw new DiscordError(res.status, `${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  throw new DiscordError(429, "Discord is rate limiting us. Try again in a moment.");
}

const bot = () => `Bot ${env.botToken}`;

// ── Small in-memory cache so page loads don't hit Discord's rate limits ──
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}
export function forget(prefix: string): void {
  for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
}

// ── OAuth ──

export function authorizeUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.clientId,
    response_type: "code",
    redirect_uri: `${env.dashboardUrl}/api/auth/callback`,
    scope: "identify guilds",
    state,
    prompt: "none",
  });
  return `https://discord.com/oauth2/authorize?${params}`;
}

export function inviteUrl(guildId?: string): string {
  const params = new URLSearchParams({
    client_id: env.clientId,
    scope: "bot applications.commands",
    permissions: BOT_PERMISSIONS,
  });
  if (guildId) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }
  return `https://discord.com/oauth2/authorize?${params}`;
}

export async function exchangeCode(code: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.clientId,
      client_secret: env.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: `${env.dashboardUrl}/api/auth/callback`,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new DiscordError(res.status, "Discord refused the login code.");
  return res.json();
}

export function getCurrentUser(accessToken: string): Promise<DiscordUser> {
  return call("/users/@me", { auth: `Bearer ${accessToken}` });
}

export function getUserGuilds(userId: string, accessToken: string): Promise<PartialGuild[]> {
  return cached(`user-guilds:${userId}`, 60_000, () => call("/users/@me/guilds", { auth: `Bearer ${accessToken}` }));
}

// ── Bot token ──

export function getBotGuildIds(): Promise<Set<string>> {
  return cached("bot-guilds", 30_000, async () => {
    const ids = new Set<string>();
    let after = "0";
    for (;;) {
      const page = await call<PartialGuild[]>(`/users/@me/guilds?limit=200&after=${after}`, { auth: bot() });
      page.forEach((g) => ids.add(g.id));
      if (page.length < 200) break;
      after = page[page.length - 1]!.id;
    }
    return ids;
  });
}

export function getGuildChannels(guildId: string): Promise<Channel[]> {
  return cached(`channels:${guildId}`, 30_000, () => call(`/guilds/${guildId}/channels`, { auth: bot() }));
}

export function getGuildRoles(guildId: string): Promise<Role[]> {
  return cached(`roles:${guildId}`, 30_000, () => call(`/guilds/${guildId}/roles`, { auth: bot() }));
}

export async function getMessage(channelId: string, messageId: string): Promise<{ id: string; channel_id: string }> {
  return call(`/channels/${channelId}/messages/${messageId}`, { auth: bot() });
}

/** Deletes one of the bot's messages. A message that's already gone counts as deleted. */
export async function deleteMessage(channelId: string, messageId: string): Promise<void> {
  try {
    await call(`/channels/${channelId}/messages/${messageId}`, { method: "DELETE", auth: bot() });
  } catch (err) {
    if (!(err instanceof DiscordError && err.status === 404)) throw err;
  }
}

/** Makes the bot react, which is also how we check the emoji is usable. */
export async function addBotReaction(channelId: string, messageId: string, emoji: string): Promise<void> {
  // Custom emojis need "name:id"; the name can be anything.
  const encoded = /^\d{17,20}$/.test(emoji) ? `e:${emoji}` : encodeURIComponent(emoji);
  await call(`/channels/${channelId}/messages/${messageId}/reactions/${encoded}/@me`, { method: "PUT", auth: bot() });
}

export interface GuildMemberLite {
  user: DiscordUser;
  nick: string | null;
  avatar: string | null;
}

export async function getMembers(guildId: string, ids: string[]): Promise<Map<string, GuildMemberLite>> {
  const out = new Map<string, GuildMemberLite>();
  await Promise.all(
    ids.map(async (id) => {
      try {
        const m = await cached(`member:${guildId}:${id}`, 5 * 60_000, () =>
          call<GuildMemberLite>(`/guilds/${guildId}/members/${id}`, { auth: bot() }),
        );
        out.set(id, m);
      } catch {
        // They left the server.
      }
    }),
  );
  return out;
}

// ── Helpers ──

export function canManage(g: PartialGuild): boolean {
  const p = BigInt(g.permissions);
  return g.owner || (p & PERM.ADMINISTRATOR) !== 0n || (p & PERM.MANAGE_GUILD) !== 0n;
}

export function guildIconUrl(g: { id: string; icon: string | null }, size = 128): string | null {
  return g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=${size}` : null;
}

export function userAvatarUrl(u: { id: string; avatar: string | null }, size = 64): string {
  if (u.avatar) return `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=${size}`;
  const index = Number((BigInt(u.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

/** Text-like channels, ordered the way Discord shows them, with their category name. */
export function textChannels(channels: Channel[], types: number[] = [ChannelType.Text, ChannelType.Announcement]) {
  const categories = new Map(channels.filter((c) => c.type === ChannelType.Category).map((c) => [c.id, c]));
  return channels
    .filter((c) => types.includes(c.type))
    .sort((a, b) => {
      const pa = a.parent_id ? (categories.get(a.parent_id)?.position ?? -1) : -1;
      const pb = b.parent_id ? (categories.get(b.parent_id)?.position ?? -1) : -1;
      return pa - pb || a.position - b.position;
    })
    .map((c) => ({ id: c.id, name: c.name, type: c.type, category: c.parent_id ? (categories.get(c.parent_id)?.name ?? null) : null }));
}

/** Roles a member can be given: not @everyone, not a bot's own role. Highest first. */
export function assignableRoles(roles: Role[], guildId: string) {
  return roles
    .filter((r) => r.id !== guildId && !r.managed)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : null }));
}

/** Categories, in Discord's order. */
export function categoryChannels(channels: Channel[]) {
  return channels
    .filter((c) => c.type === ChannelType.Category)
    .sort((a, b) => a.position - b.position)
    .map((c) => ({ id: c.id, name: c.name }));
}
