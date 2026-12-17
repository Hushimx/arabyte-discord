import { listReactionRoles } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, Field, Flash, PageHeader, RoleSelect } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, getGuildChannels, getGuildRoles } from "@/lib/discord";
import { addReactionRoleAction, removeReactionRoleAction } from "../actions";

export const metadata = { title: "Reaction roles" };

function EmojiView({ value }: { value: string }) {
  if (/^\d{17,20}$/.test(value)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`https://cdn.discordapp.com/emojis/${value}.png?size=48`} alt="custom emoji" width={24} height={24} />;
  }
  return <span className="text-xl leading-none">{value}</span>;
}

export default async function ReactionRolesPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [rows, roles, channels] = await Promise.all([listReactionRoles(db(), guildId), getGuildRoles(guildId), getGuildChannels(guildId)]);
  const roleList = assignableRoles(roles, guildId);
  const roleById = new Map(roleList.map((r) => [r.id, r]));
  const channelName = new Map(channels.map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Reaction roles"
        description="Members get a role when they react to a message with an emoji, and lose it when they remove the reaction."
      />
      <Flash saved={saved} error={error} />

      <div className="grid gap-6">
        <Card title="Add a reaction role">
          <form action={addReactionRoleAction.bind(null, guildId)} className="grid gap-5">
            <Field label="Message link" htmlFor="messageLink" hint="In Discord: right-click the message → Copy Message Link. Turn on Developer Mode if you don't see it.">
              <input id="messageLink" name="messageLink" required placeholder="https://discord.com/channels/…" className="input font-mono" />
            </Field>
            <div className="flex flex-wrap gap-5">
              <div className="w-40">
                <Field label="Emoji" htmlFor="emoji" hint="Paste 🔥 or <:name:id>">
                  <input id="emoji" name="emoji" required maxLength={60} className="input" />
                </Field>
              </div>
              <div className="min-w-48 flex-1">
                <Field label="Role" htmlFor="roleId">
                  <RoleSelect name="roleId" roles={roleList} required />
                </Field>
              </div>
            </div>
            <div>
              <SubmitButton>Add reaction role</SubmitButton>
            </div>
          </form>
        </Card>

        <Card title="Current reaction roles">
          {rows.length === 0 ? (
            <p className="text-sm text-muted">None yet.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rows.map((r) => {
                const role = roleById.get(r.roleId);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <EmojiView value={r.emoji} />
                    <span aria-hidden className="text-muted">
                      →
                    </span>
                    <span className="font-medium">{role ? `@${role.name}` : "Deleted role"}</span>
                    <a
                      href={`https://discord.com/channels/${r.guildId}/${r.channelId}/${r.messageId}`}
                      className="min-w-0 flex-1 truncate text-muted hover:text-accent"
                      target="_blank"
                      rel="noreferrer"
                    >
                      message in #{channelName.get(r.channelId) ?? "unknown"}
                    </a>
                    <form action={removeReactionRoleAction.bind(null, guildId)}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton variant="danger">Remove</SubmitButton>
                    </form>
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
