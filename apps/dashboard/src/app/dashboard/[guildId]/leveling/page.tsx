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
        description="Members have two separate levels. Chat level: 15–25 XP for a message, once a minute. Voice level: 10 XP for each minute in voice with someone else. For both, going from level n to n+1 takes 5n² + 50n + 100 XP."
      />
      <Flash saved={saved} error={error} />

      <form action={saveLeveling.bind(null, guildId)} className="grid gap-6">
        <Card title="XP">
          <Toggle name="levelingEnabled" label="Members earn XP" defaultChecked={settings.levelingEnabled} />
          <Toggle
            name="voiceXpEnabled"
            label="Voice levels"
            description="Members earn voice XP only while unmuted, not deafened, outside the AFK channel, and with at least one other person."
            defaultChecked={settings.voiceXpEnabled}
          />
          <Field label="XP multiplier" htmlFor="xpMultiplier" hint="1 is normal. 2 doubles chat and voice XP, 0.5 halves it. Up to 5.">
            <input id="xpMultiplier" name="xpMultiplier" type="number" min={0} max={5} step={0.1} defaultValue={settings.xpMultiplier} className="input max-w-32" />
          </Field>
          <Field label="Channels where messages don't earn chat XP" hint="Good for spam, bot-command and counting channels. Threads follow their parent channel.">
            <CheckList
              name="noXpChannelIds"
              items={allChannels.map((c) => ({ id: c.id, label: `${c.type === ChannelType.Voice ? "🔊" : "#"} ${c.name}`, sub: c.category }))}
              defaultValues={settings.noXpChannelIds}
              empty="No channels found."
            />
          </Field>
        </Card>

        <Card title="Chat level-ups">
          <Field label="Channel" htmlFor="levelUpChannelId" hint="When this is empty, the message goes where the member was chatting.">
            <ChannelSelect id="levelUpChannelId" name="levelUpChannelId" channels={text} defaultValue={settings.levelUpChannelId} noneLabel="Where they were chatting" />
          </Field>
          <Field label="Message" htmlFor="levelUpMessage" hint={TEMPLATE_HELP}>
            <textarea id="levelUpMessage" name="levelUpMessage" rows={2} maxLength={1500} dir="auto" defaultValue={settings.levelUpMessage} className="input" />
          </Field>
        </Card>

        <Card title="Voice level-ups">
          <Field
            label="Channel"
            htmlFor="voiceLevelUpChannelId"
            hint="When this is empty, voice level-ups go to the chat level-up channel. If that's empty too, they aren't announced."
          >
            <ChannelSelect
              id="voiceLevelUpChannelId"
              name="voiceLevelUpChannelId"
              channels={text}
              defaultValue={settings.voiceLevelUpChannelId}
              noneLabel="Same as chat level-ups"
            />
          </Field>
          <Field label="Message" htmlFor="voiceLevelUpMessage" hint={TEMPLATE_HELP}>
            <textarea
              id="voiceLevelUpMessage"
              name="voiceLevelUpMessage"
              rows={2}
              maxLength={1500}
              dir="auto"
              defaultValue={settings.voiceLevelUpMessage}
              className="input"
            />
          </Field>
        </Card>

        <Card title="Reward roles">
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
        <Card title="Role rewards" description="Roles members get when they reach a chat level or a voice level. Each reward follows one of the two.">
          {rewards.length === 0 ? (
            <p className="text-sm text-muted">No rewards yet.</p>
          ) : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rewards.map((r) => {
                const role = roleName.get(r.roleId);
                return (
                  <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className={`w-16 font-mono text-xs uppercase ${r.type === "voice" ? "text-voice" : "text-accent"}`}>{r.type}</span>
                    <span className="w-16 font-mono">lvl {r.level}</span>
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
            <div className="w-32">
              <Field label="Level type" htmlFor="type">
                <select id="type" name="type" defaultValue="chat" className="input">
                  <option value="chat">Chat</option>
                  <option value="voice">Voice</option>
                </select>
              </Field>
            </div>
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
