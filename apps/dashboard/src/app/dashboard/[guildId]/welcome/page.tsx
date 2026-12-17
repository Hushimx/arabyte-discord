import { getSettings, TEMPLATE_HELP } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, ChannelSelect, CheckList, Field, Flash, PageHeader, Toggle } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, getGuildChannels, getGuildRoles, textChannels } from "@/lib/discord";
import { saveWelcome } from "../actions";

export const metadata = { title: "Welcome & farewell" };

export default async function WelcomePage({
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
  const roleItems = assignableRoles(roles, guildId).map((r) => ({ id: r.id, label: `@${r.name}`, color: r.color }));

  return (
    <>
      <PageHeader title="Welcome & farewell" description="Greet new members with a message and an image card, and say goodbye when they leave." />
      <Flash saved={saved} error={error} />
      <form action={saveWelcome.bind(null, guildId)} className="grid gap-6">
        <Card title="Welcome">
          <Toggle name="welcomeEnabled" label="Send a welcome message" defaultChecked={settings.welcomeEnabled} />
          <Field label="Channel" htmlFor="welcomeChannelId">
            <ChannelSelect name="welcomeChannelId" channels={text} defaultValue={settings.welcomeChannelId} noneLabel="Pick a channel" />
          </Field>
          <Field label="Message" htmlFor="welcomeMessage" hint={TEMPLATE_HELP}>
            <textarea id="welcomeMessage" name="welcomeMessage" rows={3} maxLength={1500} dir="auto" defaultValue={settings.welcomeMessage} className="input" />
          </Field>
          <Toggle
            name="welcomeCard"
            label="Attach an image card"
            description="The member's avatar and name on an Arabyte-style card. Also used for farewells."
            defaultChecked={settings.welcomeCard}
          />
          <Field label="Card accent color" htmlFor="accentColor" hint="Also used on /rank cards.">
            <div className="flex items-center gap-3">
              <input id="accentColor" name="accentColor" type="color" defaultValue={settings.accentColor} className="h-10 w-14 cursor-pointer rounded-lg border border-line bg-bg p-1" />
              <span className="font-mono text-sm text-muted">{settings.accentColor}</span>
            </div>
          </Field>
        </Card>

        <Card title="Auto roles" description="Roles every new member gets the moment they join. Bots don't get them.">
          <CheckList name="autoRoleIds" items={roleItems} defaultValues={settings.autoRoleIds} empty="This server has no roles the bot can hand out." />
          <p className="hint">The bot's own role must be above these roles in Server Settings → Roles.</p>
        </Card>

        <Card title="Farewell">
          <Toggle name="farewellEnabled" label="Send a message when someone leaves" defaultChecked={settings.farewellEnabled} />
          <Field label="Channel" htmlFor="farewellChannelId">
            <ChannelSelect name="farewellChannelId" channels={text} defaultValue={settings.farewellChannelId} noneLabel="Pick a channel" />
          </Field>
          <Field label="Message" htmlFor="farewellMessage" hint={TEMPLATE_HELP}>
            <textarea id="farewellMessage" name="farewellMessage" rows={2} maxLength={1500} dir="auto" defaultValue={settings.farewellMessage} className="input" />
          </Field>
        </Card>

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton />
          <p className="text-xs text-muted">
            Try it in Discord with <code className="font-mono text-ink">/welcome</code>.
          </p>
        </div>
      </form>
    </>
  );
}
