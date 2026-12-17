import { getSettings } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, ChannelSelect, CheckList, Field, Flash, NumberInput, PageHeader, RoleSelect, Select, Toggle } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, getGuildChannels, getGuildRoles, textChannels } from "@/lib/discord";
import { saveProtection } from "../actions";

export const metadata = { title: "Protection" };

const RAID_ACTIONS = [
  ["kick", "Kick them (they can rejoin later)"],
  ["timeout", "Time them out for a day"],
  ["none", "Let them in, just alert staff"],
] as const;

const AGE_ACTIONS = [
  ["kick", "Kick them, with a DM saying when they can join"],
  ["timeout", "Time them out until the account is old enough (max 28 days)"],
] as const;

const NUKE_ACTIONS = [
  ["strip", "Remove all their roles"],
  ["kick", "Kick them"],
  ["ban", "Ban them"],
] as const;

export default async function ProtectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [settings, channels, roles] = await Promise.all([getSettings(db(), guildId), getGuildChannels(guildId), getGuildRoles(guildId)]);
  const text = textChannels(channels);
  const roleList = assignableRoles(roles, guildId);

  return (
    <>
      <PageHeader
        title="Protection"
        description="Stops raids, keeps out brand-new accounts and catches anyone (or any bot) that starts wrecking the server. Spam, mass mentions and bad words are handled by Discord's AutoMod."
      />
      <Flash saved={saved} error={error} />

      <form action={saveProtection.bind(null, guildId)} className="grid gap-6">
        <Card title="Raids" description="When many accounts join at once, the bot turns on raid mode for a while.">
          <Toggle name="antiRaidEnabled" label="Detect raids" defaultChecked={settings.antiRaidEnabled} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Raid = this many joins…" htmlFor="raidJoinThreshold">
              <NumberInput name="raidJoinThreshold" defaultValue={settings.raidJoinThreshold} min={3} max={100} />
            </Field>
            <Field label="…within this many seconds" htmlFor="raidJoinWindowSeconds">
              <NumberInput name="raidJoinWindowSeconds" defaultValue={settings.raidJoinWindowSeconds} min={3} max={120} />
            </Field>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="During raid mode, new members are…" htmlFor="raidAction" hint="This also applies to the accounts that set it off.">
              <Select name="raidAction" options={RAID_ACTIONS} defaultValue={settings.raidAction} />
            </Field>
            <Field label="Raid mode lasts (minutes)" htmlFor="raidModeMinutes" hint="Staff can end it early with /raidmode off, or start it with /raidmode on.">
              <NumberInput name="raidModeMinutes" defaultValue={settings.raidModeMinutes} min={1} max={1440} />
            </Field>
          </div>
          <Toggle
            name="raidPauseInvites"
            label="Pause invites during raid mode"
            description="Nobody can join with an invite until raid mode ends. Needs the Manage Server permission on the bot's role."
            defaultChecked={settings.raidPauseInvites}
          />
        </Card>

        <Card title="New accounts" description="Raiders and spammers usually use accounts made minutes ago.">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Minimum account age (days)" htmlFor="minAccountAgeDays" hint="0 turns this off. 3 to 7 days stops most throwaway accounts.">
              <NumberInput name="minAccountAgeDays" defaultValue={settings.minAccountAgeDays} min={0} max={365} />
            </Field>
            <Field label="Younger accounts are…" htmlFor="accountAgeAction">
              <Select name="accountAgeAction" options={AGE_ACTIONS} defaultValue={settings.accountAgeAction} />
            </Field>
          </div>
        </Card>

        <Card
          title="Anti-nuke"
          description="If someone's account gets hacked, or a staff member goes rogue, they can delete channels and ban everyone in seconds. This stops them."
        >
          <Toggle name="antiNukeEnabled" label="Watch for mass bans, kicks and deletions" defaultChecked={settings.antiNukeEnabled} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Limit: this many actions…" htmlFor="nukeThreshold" hint="Bans, kicks, channel deletions and role deletions all count, including /ban and /kick. Keep it above what your staff do by hand in a busy minute.">
              <NumberInput name="nukeThreshold" defaultValue={settings.nukeThreshold} min={2} max={50} />
            </Field>
            <Field label="…within this many seconds" htmlFor="nukeWindowSeconds">
              <NumberInput name="nukeWindowSeconds" defaultValue={settings.nukeWindowSeconds} min={10} max={3600} />
            </Field>
          </div>
          <Field label="Whoever goes over the limit" htmlFor="nukeAction" hint="Bots that go over the limit are always kicked or banned.">
            <Select name="nukeAction" options={NUKE_ACTIONS} defaultValue={settings.nukeAction} />
          </Field>
          <Toggle
            name="antiBotAdd"
            label="Only trusted members can add bots"
            description="A bot added by anyone else is removed right away."
            defaultChecked={settings.antiBotAdd}
          />
          <Field
            label="Trusted roles"
            hint="Members with these roles are never stopped. The server owner is always trusted. Keep this list short: a hacked admin account is exactly what this protects against."
          >
            <CheckList
              name="trustedRoleIds"
              items={roleList.map((r) => ({ id: r.id, label: `@${r.name}`, color: r.color }))}
              defaultValues={settings.trustedRoleIds}
              empty="This server has no roles yet."
            />
          </Field>
          <p className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
            The bot can only act on members whose highest role is below its own. Drag the bot's role near the top in Server Settings → Roles.
          </p>
        </Card>

        <Card title="Alerts">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Alert channel" htmlFor="protectionLogChannelId" hint="Uses the mod log if empty.">
              <ChannelSelect name="protectionLogChannelId" channels={text} defaultValue={settings.protectionLogChannelId} noneLabel="Same as the mod log" />
            </Field>
            <Field label="Ping this role on raids and anti-nuke" htmlFor="protectionAlertRoleId">
              <RoleSelect name="protectionAlertRoleId" roles={roleList} defaultValue={settings.protectionAlertRoleId} noneLabel="Don't ping anyone" />
            </Field>
          </div>
        </Card>

        <div>
          <SubmitButton />
        </div>
      </form>
    </>
  );
}
