import Link from "next/link";
import { countRankedMembers, countTickets, getLeaderboard, getSettings, levelOf, listCases, listGiveaways, listPanels, listReactionRoles, type LevelType, type MemberLevelRow } from "@arabyte/core";
import { Badge, Card, PageHeader } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { getMembers, userAvatarUrl } from "@/lib/discord";

export const metadata = { title: "Overview" };

export default async function Overview({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuild(guildId);
  const [settings, rankedChat, topChat, rankedVoice, topVoice, cases, reactionRoles, panels, tickets, giveaways] = await Promise.all([
    getSettings(db(), guildId),
    countRankedMembers(db(), guildId, "chat"),
    getLeaderboard(db(), guildId, "chat", 10),
    countRankedMembers(db(), guildId, "voice"),
    getLeaderboard(db(), guildId, "voice", 10),
    listCases(db(), guildId, 5),
    listReactionRoles(db(), guildId),
    listPanels(db(), guildId),
    countTickets(db(), guildId),
    listGiveaways(db(), guildId, ["running"], 25),
  ]);
  const members = await getMembers(guildId, [...new Set([...topChat, ...topVoice].map((t) => t.userId))]);
  const base = `/dashboard/${guildId}`;

  const modules = [
    { href: `${base}/welcome`, name: "Welcome messages", on: settings.welcomeEnabled },
    { href: `${base}/welcome`, name: "Farewell messages", on: settings.farewellEnabled },
    { href: `${base}/leveling`, name: "Levels", on: settings.levelingEnabled },
    { href: `${base}/moderation`, name: "Mod log", on: !!settings.modLogChannelId },
    { href: `${base}/moderation`, name: "Server log", on: !!settings.logChannelId },
    { href: `${base}/protection`, name: "Raid protection", on: settings.antiRaidEnabled },
    { href: `${base}/protection`, name: "Anti-nuke", on: settings.antiNukeEnabled },
    { href: `${base}/protection`, name: "New-account filter", on: settings.minAccountAgeDays > 0 },
    { href: `${base}/tickets`, name: `Tickets (${tickets.open} open)`, on: panels.length > 0 },
    { href: `${base}/giveaways`, name: `Giveaways (${giveaways.length} running)`, on: giveaways.length > 0 },
    { href: `${base}/reaction-roles`, name: `Reaction roles (${reactionRoles.length})`, on: reactionRoles.length > 0 },
  ];

  return (
    <>
      <PageHeader title={guild.name} description="What the bot is doing in this server. Pick a section to change it." />
      <div className="grid gap-6">
        <Card title="Features">
          <ul className="grid gap-2 sm:grid-cols-2">
            {modules.map((m) => (
              <li key={m.name}>
                <Link href={m.href} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-4 py-3 text-sm hover:border-muted">
                  <span>{m.name}</span>
                  <Badge on={m.on}>{m.on ? "On" : "Off"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>

        <Leaderboard title="Chat leaderboard" type="chat" ranked={rankedChat} rows={topChat} members={members} />
        <Leaderboard title="Voice leaderboard" type="voice" ranked={rankedVoice} rows={topVoice} members={members} />

        <Card title="Recent moderation" aside={<Link href={`${base}/moderation`} className="text-sm text-accent hover:underline">See all</Link>}>
          {cases.length === 0 ? (
            <p className="text-sm text-muted">No moderation actions yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {cases.map((c) => (
                <li key={c.id} className="flex flex-wrap gap-x-3">
                  <span className="font-mono text-muted">#{c.caseNumber}</span>
                  <span className="font-medium capitalize">{c.type}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{c.reason ?? "No reason given"}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Leaderboard({
  title,
  type,
  ranked,
  rows,
  members,
}: {
  title: string;
  type: LevelType;
  ranked: number;
  rows: MemberLevelRow[];
  members: Awaited<ReturnType<typeof getMembers>>;
}) {
  const what = type === "chat" ? "chat" : "voice";
  return (
    <Card title={title} description={`${ranked.toLocaleString("en")} members have earned ${what} XP.`}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Nobody has earned {what} XP yet.</p>
      ) : (
        <ol className="divide-y divide-line">
          {rows.map((row, i) => {
            const m = members.get(row.userId);
            const name = m?.nick ?? m?.user.global_name ?? m?.user.username ?? "Left the server";
            const { xp, level } = levelOf(row, type);
            return (
              <li key={row.userId} className="flex items-center gap-3 py-2.5">
                <span className="w-7 text-right font-mono text-sm text-muted">{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={userAvatarUrl(m?.user ?? { id: row.userId, avatar: null })} alt="" width={32} height={32} className="rounded-full" />
                <span className="min-w-0 flex-1 truncate text-left text-sm font-medium" dir="auto">
                  {name}
                </span>
                <span className="font-mono text-xs text-muted">{xp.toLocaleString("en")} xp</span>
                <span className={`w-16 text-right font-mono text-sm font-bold ${type === "voice" ? "text-voice" : "text-accent"}`}>lvl {level}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
