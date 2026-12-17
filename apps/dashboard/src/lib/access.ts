import "server-only";
import { notFound, redirect } from "next/navigation";
import { canManage, getBotGuildIds, getUserGuilds, type PartialGuild } from "./discord";
import { getSession, type Session } from "./session";

export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/api/auth/login");
  return session;
}

/** Servers the signed-in user can manage, and whether the bot is in each. */
export async function manageableGuilds(session: Session): Promise<(PartialGuild & { botIn: boolean })[]> {
  const [guilds, botGuilds] = await Promise.all([getUserGuilds(session.userId, session.accessToken), getBotGuildIds()]);
  return guilds
    .filter(canManage)
    .map((g) => ({ ...g, botIn: botGuilds.has(g.id) }))
    .sort((a, b) => Number(b.botIn) - Number(a.botIn) || a.name.localeCompare(b.name));
}

/**
 * Every page and action under /dashboard/[guildId] calls this. It makes sure the user is signed in,
 * can manage the server (Manage Server or Administrator), and that the bot is in it.
 */
export async function requireGuild(guildId: string): Promise<{ session: Session; guild: PartialGuild }> {
  if (!/^\d{17,20}$/.test(guildId)) notFound();
  const session = await requireSession();
  const guilds = await manageableGuilds(session);
  const guild = guilds.find((g) => g.id === guildId);
  if (!guild) notFound();
  if (!guild.botIn) redirect(`/dashboard?invite=${guildId}`);
  return { session, guild };
}
