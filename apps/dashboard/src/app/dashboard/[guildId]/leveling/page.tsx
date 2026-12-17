import { getSettings, listRewards, TEMPLATE_HELP } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, ChannelSelect, CheckList, Field, Flash, PageHeader, RoleSelect, Toggle } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, ChannelType, getGuildChannels, getGuildRoles, textChannels } from "@/lib/discord";
import { addRewardAction, removeRewardAction, saveLeveling } from "../actions";

export const metadata = { title: "Levels" };

export default async function LevelingPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [settings, rewards, channels, roles] = await Promise.all([
    getSettings(db(), guildId),
    listRewards(db(), guildId),
    getGuildChannels(guildId),
    getGuildRoles(guildId),
  ]);
  const text = textChannels(channels);
  const allChannels = textChannels(channels, [ChannelType.Text, ChannelType.Announcement, ChannelType.Forum, ChannelType.Voice, ChannelType.Stage]);
  const roleList = assignableRoles(roles, guildId);
  const roleName = new Map(roleList.map((r) => [r.id, r]));

  return (
    <>
      <PageHeader
        title="Levels"
        description="Members earn 15–25 XP for a message (once a minute) and 10 XP for each minute in voice with someone else. Going from level n to n+1 takes 5n² + 50n + 100 XP."
      />
      <Flash saved={saved} error={error} />

      <form action={saveLeveling.bind(null, guildId)} className="grid gap-6">
        <Card title="XP">
          <Toggle name="levelingEnabled" label="Members earn XP" defaultChecked={settings.levelingEnabled} />
          <Toggle
            name="voiceXpEnabled"
            label="Voice XP"
            description="Only while unmuted, not deafened, outside the AFK channel, and with at least one other person."
            defaultChecked={settings.voiceXpEnabled}
          />
          <Field label="XP multiplier" htmlFor="xpMultiplier" hint="1 is normal. 2 doubles all XP, 0.5 halves it. Up to 5.">
            <input id="xpMultiplier" name="xpMultiplier" type="number" min={0} max={5} step={0.1} defaultValue={settings.xpMultiplier} className="input max-w-32" />
          </Field>
          <Field label="Channels where messages don't earn XP" hint="Good for spam, bot-command and counting channels. Threads follow their parent channel.">
            <CheckList
              name="noXpChannelIds"
              items={allChannels.map((c) => ({ id: c.id, label: `${c.type === ChannelType.Voice ? "🔊" : "#"} ${c.name}`, sub: c.category }))}
              defaultValues={settings.noXpChannelIds}
              empty="No channels found."
            />
          </Field>
        </Card>

        <Card title="Level-up message">
          <Field label="Channel" htmlFor="levelUpChannelId" hint="When this is empty, the message goes where the member was chatting. Voice level-ups are only announced in a set channel.">
            <ChannelSelect name="levelUpChannelId" channels={text} defaultValue={settings.levelUpChannelId} noneLabel="Where they were chatting" />
          </Field>
          <Field label="Message" htmlFor="levelUpMessage" hint={TEMPLATE_HELP}>
            <textarea id="levelUpMessage" name="levelUpMessage" rows={2} maxLength={1500} dir="auto" defaultValue={settings.levelUpMessage} className="input" />
          </Field>
          <Toggle
            name="stackRewards"
            label="Keep earlier reward roles"
            description="On: members keep every reward role they reached. Off: they only keep the highest one."
            defaultChecked={settings.stackRewards}
          />
        </Card>

        <div>
          <SubmitButton />
        </div>
      </form>

      <div className="mt-6">
        <Card title="Role rewards" description="Roles members get when they reach a level.">
          {rewards.length === 0 ? (
            <p className="text-sm text-muted">No rewards yet.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rewards.map((r) => {
                const role = roleName.get(r.roleId);
                return (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="w-20 font-mono text-accent">lvl {r.level}</span>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: role?.color ?? "#9AA2B0" }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{role ? `@${role.name}` : "Deleted role"}</span>
                    <form action={removeRewardAction.bind(null, guildId)}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton variant="danger">Remove</SubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          <form action={addRewardAction.bind(null, guildId)} className="flex flex-wrap items-end gap-3">
            <div className="w-28">
              <Field label="Level" htmlFor="level">
                <input id="level" name="level" type="number" min={1} max={500} required className="input" />
              </Field>
            </div>
            <div className="min-w-48 flex-1">
              <Field label="Role" htmlFor="roleId">
                <RoleSelect name="roleId" roles={roleList} required />
              </Field>
            </div>
            <SubmitButton>Add reward</SubmitButton>
          </form>
        </Card>
      </div>
    </>
  );
}
