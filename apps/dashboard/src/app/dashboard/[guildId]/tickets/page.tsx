import { DEFAULT_TICKET_OPEN_MESSAGE, getSettings, listPanels, listTickets, TEMPLATE_HELP, type TicketPanelRow } from "@arabyte/core";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge, Card, ChannelSelect, CheckList, Field, Flash, NumberInput, PageHeader, Toggle } from "@/components/ui";
import { requireGuild } from "@/lib/access";
import { db } from "@/lib/db";
import { assignableRoles, categoryChannels, getGuildChannels, getGuildRoles, getMembers, textChannels } from "@/lib/discord";
import { createPanelAction, deletePanelAction, repostPanelAction, saveTicketSettings, updatePanelAction } from "../actions";

export const metadata = { title: "Tickets" };

type Options = {
  text: ReturnType<typeof textChannels>;
  categories: { id: string; name: string }[];
  roles: ReturnType<typeof assignableRoles>;
};

/** The same fields create a panel and edit one. */
function PanelFields({ panel, options, prefix }: { panel?: TicketPanelRow; options: Options; prefix: string }) {
  const id = (name: string) => `${prefix}-${name}`;
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Post the panel in" htmlFor={id("channelId")}>
          <ChannelSelect id={id("channelId")} name="channelId" channels={options.text} defaultValue={panel?.channelId} noneLabel="Pick a channel" />
        </Field>
        <Field label="Put new tickets in" htmlFor={id("categoryId")} hint="A category only staff can see works best.">
          <select id={id("categoryId")} name="categoryId" defaultValue={panel?.categoryId ?? ""} className="input">
            <option value="">No category (top of the list)</option>
            {options.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
        <Field label="Title" htmlFor={id("title")}>
          <input id={id("title")} name="title" required maxLength={100} defaultValue={panel?.title ?? "Support"} className="input" dir="auto" />
        </Field>
        <Field label="Button text" htmlFor={id("buttonLabel")}>
          <input id={id("buttonLabel")} name="buttonLabel" required maxLength={80} defaultValue={panel?.buttonLabel ?? "Open a ticket"} className="input" dir="auto" />
        </Field>
      </div>
      <Field label="Description" htmlFor={id("description")} hint="Shown above the button. Leave empty for a short default.">
        <textarea id={id("description")} name="description" rows={3} maxLength={2000} defaultValue={panel?.description ?? ""} className="input" dir="auto" />
      </Field>
      <Field label="Staff roles" hint="These roles see every ticket from this panel and get pinged when one opens. Members with Manage Channels always count as staff.">
        <CheckList
          name="staffRoleIds"
          items={options.roles.map((r) => ({ id: r.id, label: `@${r.name}`, color: r.color }))}
          defaultValues={panel?.staffRoleIds ?? []}
          empty="This server has no roles yet."
        />
      </Field>
      <Field label="First message in the ticket" htmlFor={id("openMessage")} hint={TEMPLATE_HELP.replace(" · {level} level", "")}>
        <textarea
          id={id("openMessage")}
          name="openMessage"
          rows={2}
          maxLength={1500}
          defaultValue={panel?.openMessage ?? ""}
          placeholder={DEFAULT_TICKET_OPEN_MESSAGE}
          className="input"
          dir="auto"
        />
      </Field>
    </>
  );
}

export default async function TicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { guildId } = await params;
  const { saved, error } = await searchParams;
  await requireGuild(guildId);
  const [settings, panels, tickets, channels, roles] = await Promise.all([
    getSettings(db(), guildId),
    listPanels(db(), guildId),
    listTickets(db(), guildId, 25),
    getGuildChannels(guildId),
    getGuildRoles(guildId),
  ]);
  const options: Options = { text: textChannels(channels), categories: categoryChannels(channels), roles: assignableRoles(roles, guildId) };
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const people = await getMembers(guildId, [...new Set(tickets.flatMap((t) => [t.ownerId, ...(t.claimedBy ? [t.claimedBy] : [])]))]);
  const nameOf = (id: string) => {
    const m = people.get(id);
    return m ? (m.nick ?? m.user.global_name ?? m.user.username) : "Left the server";
  };

  return (
    <>
      <PageHeader
        title="Tickets"
        description="Members press a button to open a private channel with your staff. Closing hides it from the member; deleting saves an HTML transcript to the ticket log and removes the channel."
      />
      <Flash saved={saved} error={error} />

      <form action={saveTicketSettings.bind(null, guildId)} className="grid gap-6">
        <Card title="Settings">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Ticket log" htmlFor="ticketLogChannelId" hint="Opened, closed and deleted tickets, with the transcript.">
              <ChannelSelect name="ticketLogChannelId" channels={options.text} defaultValue={settings.ticketLogChannelId} noneLabel="Off" />
            </Field>
            <Field label="Open tickets per member" htmlFor="ticketMaxOpen">
              <NumberInput name="ticketMaxOpen" defaultValue={settings.ticketMaxOpen} min={1} max={5} />
            </Field>
          </div>
          <Toggle name="ticketDmTranscript" label="Send the member a copy" description="When a ticket is deleted, DM its owner the transcript." defaultChecked={settings.ticketDmTranscript} />
          <div>
            <SubmitButton />
          </div>
        </Card>
      </form>

      <div className="mt-6 grid gap-6">
        <Card title="Panels" description="Each panel is a message with an “Open a ticket” button. You can have several, for example Support and Reports.">
          {panels.length === 0 ? (
            <p className="text-sm text-muted">No panels yet. Create one below.</p>
          ) : (
            <ul className="space-y-3">
              {panels.map((p) => {
                const posted = !!p.messageId && !!p.syncedAt && p.syncedAt.getTime() >= p.updatedAt.getTime();
                return (
                  <li key={p.id} className="rounded-xl border border-line bg-bg">
                    <details>
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3 px-4 py-3">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-left font-medium" dir="auto">
                            {p.title}
                          </span>
                          <span className="block text-xs text-muted">
                            #{channelName.get(p.channelId) ?? "deleted-channel"} · {(p.staffRoleIds ?? []).length} staff role
                            {(p.staffRoleIds ?? []).length === 1 ? "" : "s"}
                          </span>
                        </span>
                        <Badge on={posted}>{posted ? "Posted" : "Waiting for the bot"}</Badge>
                        <span className="text-xs text-accent">Edit</span>
                      </summary>
                      <div className="space-y-5 border-t border-line px-4 py-4">
                        <form action={updatePanelAction.bind(null, guildId)} className="space-y-5">
                          <input type="hidden" name="id" value={p.id} />
                          <PanelFields panel={p} options={options} prefix={`p${p.id}`} />
                          <SubmitButton>Save panel</SubmitButton>
                        </form>
                        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                          <form action={repostPanelAction.bind(null, guildId)}>
                            <input type="hidden" name="id" value={p.id} />
                            <SubmitButton variant="ghost">Post it again</SubmitButton>
                          </form>
                          <form action={deletePanelAction.bind(null, guildId)}>
                            <input type="hidden" name="id" value={p.id} />
                            <SubmitButton variant="danger">Delete panel</SubmitButton>
                          </form>
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="New panel">
          <form action={createPanelAction.bind(null, guildId)} className="space-y-5">
            <PanelFields options={options} prefix="new" />
            <SubmitButton>Create panel</SubmitButton>
          </form>
        </Card>

        <Card title="Recent tickets" description="Staff can use /ticket claim, /ticket add, /ticket remove, /ticket rename and /ticket close inside a ticket.">
          {tickets.length === 0 ? (
            <p className="text-sm text-muted">No tickets yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Ticket</th>
                    <th className="py-2 pr-4 font-medium">Opened by</th>
                    <th className="py-2 pr-4 font-medium">Claimed by</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 font-medium">Opened</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {tickets.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 pr-4 font-mono text-muted">#{t.number}</td>
                      <td className="max-w-48 truncate py-2 pr-4 text-left" dir="auto">
                        {nameOf(t.ownerId)}
                      </td>
                      <td className="max-w-48 truncate py-2 pr-4 text-left text-muted" dir="auto">
                        {t.claimedBy ? nameOf(t.claimedBy) : "—"}
                      </td>
                      <td className="py-2 pr-4">
                        <Badge on={t.status === "open"}>{t.status === "open" ? "Open" : t.status === "closed" ? "Closed" : "Deleted"}</Badge>
                      </td>
                      <td className="whitespace-nowrap py-2 text-muted">{t.createdAt.toISOString().slice(0, 10)}</td>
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
