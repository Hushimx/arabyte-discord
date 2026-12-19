import { countEntries, listGiveaways, MAX_GIVEAWAY_WINNERS } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge, Card, ChannelSelect, Field, Flash, PageHeader, RoleSelect } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, getGuildChannels, getGuildRoles, getMembers, textChannels } from "@/lib/discord";
import { cancelGiveawayAction, endGiveawayAction, startGiveawayAction } from "../actions";

export const metadata = { title: "Giveaways" };

function when(date: Date, now: number): string {
  const ms = date.getTime() - now;
  const abs = Math.abs(ms);
  const units: [number, string][] = [
    [86_400_000, "day"],
    [3_600_000, "hour"],
    [60_000, "minute"],
  ];
  const [size, unit] = units.find(([s]) => abs >= s) ?? [1000, "second"];
  const n = Math.max(1, Math.round(abs / size));
  const text = `${n} ${unit}${n === 1 ? "" : "s"}`;
  return ms >= 0 ? `in ${text}` : `${text} ago`;
}

export default async function GiveawaysPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [running, finished, channels, roles] = await Promise.all([
    listGiveaways(db(), guildId, ["running", "cancelling"], 25),
    listGiveaways(db(), guildId, ["ended", "cancelled"], 15),
    getGuildChannels(guildId),
    getGuildRoles(guildId),
  ]);
  const entries = await countEntries(db(), [...running, ...finished].map((g) => g.id));
  const winnerIds = [...new Set(finished.flatMap((g) => g.winnerIds ?? []))];
  const people = await getMembers(guildId, winnerIds);
  const nameOf = (id: string) => {
    const m = people.get(id);
    return m ? (m.nick ?? m.user.global_name ?? m.user.username) : "someone who left";
  };
  const text = textChannels(channels);
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const roleList = assignableRoles(roles, guildId);
  const now = Date.now();
  const messageLink = (g: { channelId: string; messageId: string | null }) =>
    g.messageId ? `https://discord.com/channels/${guildId}/${g.channelId}/${g.messageId}` : null;

  return (
    <>
      <PageHeader
        title="Giveaways"
        description="Members press 🎉 Enter on the giveaway message. When time runs out the bot picks random winners from the members who are still in the server and meet the requirements."
      />
      <Flash saved={saved} error={error} />

      <div className="grid gap-6">
        <Card title="Start a giveaway" description="You can also use /giveaway start in Discord.">
          <form action={startGiveawayAction.bind(null, guildId)} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
              <Field label="Prize" htmlFor="prize">
                <input id="prize" name="prize" required maxLength={200} placeholder="Discord Nitro (1 month)" className="input" dir="auto" />
              </Field>
              <Field label="Channel" htmlFor="channelId">
                <ChannelSelect name="channelId" channels={text} noneLabel="Pick a channel" />
              </Field>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Duration" htmlFor="duration" hint="Like 30m, 2h, 1d12h or 1w. Up to 60 days.">
                <input id="duration" name="duration" required placeholder="1d" className="input font-mono" />
              </Field>
              <Field label="Winners" htmlFor="winners">
                <input id="winners" name="winners" type="number" min={1} max={MAX_GIVEAWAY_WINNERS} defaultValue={1} required className="input" />
              </Field>
            </div>
            <Field label="Description (optional)" htmlFor="description">
              <textarea id="description" name="description" rows={2} maxLength={1000} className="input" dir="auto" />
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Only members with this role (optional)" htmlFor="requiredRoleId">
                <RoleSelect name="requiredRoleId" roles={roleList} noneLabel="Anyone can enter" />
              </Field>
              <Field label="Minimum chat level (optional)" htmlFor="minLevel" hint="0 means no minimum.">
                <input id="minLevel" name="minLevel" type="number" min={0} max={500} defaultValue={0} className="input" />
              </Field>
              <Field label="Minimum voice level (optional)" htmlFor="minVoiceLevel" hint="0 means no minimum.">
                <input id="minVoiceLevel" name="minVoiceLevel" type="number" min={0} max={500} defaultValue={0} className="input" />
              </Field>
            </div>
            <SubmitButton>Start giveaway</SubmitButton>
          </form>
        </Card>

        <Card title="Running" description="End one early to pick the winners now, or cancel it to pick no one.">
          {running.length === 0 ? (
            <p className="text-sm text-muted">No giveaways are running.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {running.map((g) => {
                const link = messageLink(g);
                const n = entries.get(g.id) ?? 0;
                return (
                  <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <span className="font-mono text-muted">#{g.id}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-left font-medium" dir="auto">
                        {link ? (
                          <a href={link} className="hover:text-accent">
                            {g.prize}
                          </a>
                        ) : (
                          g.prize
                        )}
                      </span>
                      <span className="block text-xs text-muted">
                        #{channelName.get(g.channelId) ?? "deleted-channel"} · {n} {n === 1 ? "entry" : "entries"} · {g.winnerCount} winner
                        {g.winnerCount === 1 ? "" : "s"} · ends {when(g.endsAt, now)}
                      </span>
                    </span>
                    {g.status === "cancelling" ? (
                      <Badge on={false}>Cancelling…</Badge>
                    ) : !g.messageId ? (
                      <Badge on={false}>Waiting for the bot</Badge>
                    ) : (
                      <>
                        <form action={endGiveawayAction.bind(null, guildId)}>
                          <input type="hidden" name="id" value={g.id} />
                          <SubmitButton variant="ghost">End now</SubmitButton>
                        </form>
                        <form action={cancelGiveawayAction.bind(null, guildId)}>
                          <input type="hidden" name="id" value={g.id} />
                          <SubmitButton variant="danger">Cancel</SubmitButton>
                        </form>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Finished" description="Pick new winners in Discord with /giveaway reroll.">
          {finished.length === 0 ? (
            <p className="text-sm text-muted">Nothing here yet.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {finished.map((g) => {
                const n = entries.get(g.id) ?? 0;
                const winners = g.winnerIds ?? [];
                return (
                  <li key={g.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <span className="font-mono text-muted">#{g.id}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-left font-medium" dir="auto">
                        {g.prize}
                      </span>
                      <span className="block truncate text-left text-xs text-muted" dir="auto">
                        {g.status === "cancelled"
                          ? "Cancelled"
                          : winners.length
                            ? `Won by ${winners.map(nameOf).join(", ")}`
                            : "No eligible entries"}{" "}
                        · {n} {n === 1 ? "entry" : "entries"} · {when(g.endsAt, now)}
                      </span>
                    </span>
                    <Badge on={g.status === "ended"}>{g.status === "ended" ? "Ended" : "Cancelled"}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
