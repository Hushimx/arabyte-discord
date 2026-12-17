import { getSettings, listCases } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, ChannelSelect, Field, Flash, PageHeader } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { getGuildChannels, textChannels } from "@/lib/discord";
import { saveModeration } from "../actions";

export const metadata = { title: "Moderation & logs" };

const COMMANDS = [
  ["/ban", "Ban a member, optionally deleting their recent messages"],
  ["/unban", "Lift a ban"],
  ["/kick", "Remove a member"],
  ["/timeout · /untimeout", "Mute a member for 10m, 2h, 1d… up to 28 days"],
  ["/warn · /warnings · /clearwarnings", "Track warnings per member"],
  ["/purge", "Delete up to 100 recent messages, optionally from one member"],
  ["/slowmode", "Set a channel's slowmode"],
  ["/lock · /unlock", "Stop or allow messages in a channel"],
];

export default async function ModerationPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [settings, cases, channels] = await Promise.all([getSettings(db(), guildId), listCases(db(), guildId, 50), getGuildChannels(guildId)]);
  const text = textChannels(channels);

  return (
    <>
      <PageHeader title="Moderation & logs" description="Where the bot records moderation actions and server events. Use private staff channels for both." />
      <Flash saved={saved} error={error} />

      <form action={saveModeration.bind(null, guildId)} className="grid gap-6">
        <Card title="Log channels">
          <Field label="Mod log" htmlFor="modLogChannelId" hint="Every ban, kick, timeout, warning, purge and lock, with a case number.">
            <ChannelSelect name="modLogChannelId" channels={text} defaultValue={settings.modLogChannelId} noneLabel="Off" />
          </Field>
          <Field label="Server log" htmlFor="logChannelId" hint="Members joining and leaving, and messages being edited or deleted.">
            <ChannelSelect name="logChannelId" channels={text} defaultValue={settings.logChannelId} noneLabel="Off" />
          </Field>
          <div>
            <SubmitButton />
          </div>
        </Card>
      </form>

      <div className="mt-6 grid gap-6">
        <Card title="Commands" description="Staff see these in Discord based on their permissions (for example, Ban Members for /ban).">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            {COMMANDS.map(([cmd, what]) => (
              <div key={cmd} className="contents">
                <dt className="font-mono text-accent">{cmd}</dt>
                <dd className="text-muted">{what}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title="Cases" description="The 50 most recent.">
          {cases.length === 0 ? (
            <p className="text-sm text-muted">No moderation actions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Case</th>
                    <th className="py-2 pr-4 font-medium">Action</th>
                    <th className="py-2 pr-4 font-medium">Member / channel</th>
                    <th className="py-2 pr-4 font-medium">Reason</th>
                    <th className="py-2 font-medium">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {cases.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 pr-4 font-mono text-muted">#{c.caseNumber}</td>
                      <td className="py-2 pr-4 font-medium capitalize">{c.type}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{c.userId ?? (c.channelId ? `#${c.channelId}` : "—")}</td>
                      <td className="max-w-64 truncate py-2 pr-4 text-left text-muted" dir="auto">
                        {c.reason ?? "—"}
                      </td>
                      <td className="whitespace-nowrap py-2 text-muted">{c.createdAt.toISOString().slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
