import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type OverwriteResolvable,
  type TextChannel,
} from "discord.js";
import {
  activeTicketsOf,
  attachTicketChannel,
  claimTicket,
  DEFAULT_TICKET_OPEN_MESSAGE,
  discardTicket,
  getPanel,
  renderTemplate,
  reserveTicket,
  setTicketStatus,
  type TicketPanelRow,
  type TicketRow,
} from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "./brand";
import { textChannel } from "./channels";
import { errorEmbed, okEmbed, replyError } from "./embeds";
import { log } from "./logger";
import { fetchHistory, renderTranscript } from "./transcript";

export const ticketName = (n: number) => `ticket-${String(n).padStart(4, "0")}`;

const MEMBER_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];
const STAFF_ALLOW = [...MEMBER_ALLOW, PermissionFlagsBits.ManageMessages];
const BOT_ALLOW = [...STAFF_ALLOW, PermissionFlagsBits.ManageChannels];

// ── Messages ──

export function panelMessage(panel: TicketPanelRow) {
  const embed = new EmbedBuilder()
    .setColor(colors.accent)
    .setTitle(panel.title)
    .setDescription(panel.description?.trim() || "Need help? Press the button below to open a private ticket with the staff.")
    .setFooter({ text: "Arabyte · Tickets" });
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`tk:open:${panel.id}`)
      .setStyle(ButtonStyle.Primary)
      .setLabel(panel.buttonLabel.slice(0, 80) || "Open a ticket")
      .setEmoji("🎫"),
  );
  return { embeds: [embed], components: [row] };
}

function controls(closed: boolean) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (closed) {
    row.addComponents(
      new ButtonBuilder().setCustomId("tk:reopen").setStyle(ButtonStyle.Secondary).setLabel("Reopen").setEmoji("🔓"),
      new ButtonBuilder().setCustomId("tk:delete").setStyle(ButtonStyle.Danger).setLabel("Delete").setEmoji("⛔"),
    );
  } else {
    row.addComponents(
      new ButtonBuilder().setCustomId("tk:close").setStyle(ButtonStyle.Danger).setLabel("Close").setEmoji("🔒"),
      new ButtonBuilder().setCustomId("tk:claim").setStyle(ButtonStyle.Secondary).setLabel("Claim").setEmoji("🙋"),
    );
  }
  return [row];
}

// ── Helpers ──

/** Staff are members with one of the panel's staff roles, or anyone who can manage channels. */
export function isStaff(member: GuildMember, panel: TicketPanelRow | null): boolean {
  if (member.permissions.has(PermissionFlagsBits.ManageChannels)) return true;
  return (panel?.staffRoleIds ?? []).some((id) => member.roles.cache.has(id));
}

export async function panelOf(ctx: BotContext, ticket: TicketRow): Promise<TicketPanelRow | null> {
  return ticket.panelId ? getPanel(ctx.db, ticket.guildId, ticket.panelId) : null;
}

async function ticketLog(ctx: BotContext, guild: Guild, embed: EmbedBuilder, files: AttachmentBuilder[] = []): Promise<void> {
  const settings = await ctx.settings.get(guild.id);
  const channel = await textChannel(guild, settings.ticketLogChannelId);
  if (!channel) return;
  await channel.send({ embeds: [embed], files, allowedMentions: { parse: [] } }).catch((err: Error) => log.warn("Ticket log failed:", err.message));
}

// ── Opening ──

export async function openTicket(interaction: ButtonInteraction<"cached">, panelId: number, ctx: BotContext): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild, member } = interaction;

  const panel = await getPanel(ctx.db, guild.id, panelId);
  if (!panel) return replyError(interaction, "This ticket panel was removed. Ask the staff for help.");

  const settings = await ctx.settings.get(guild.id);
  const mine = await activeTicketsOf(ctx.db, guild.id, member.id);
  // A ticket whose channel was deleted by hand no longer counts.
  const live: TicketRow[] = [];
  for (const t of mine) {
    if (t.channelId && (guild.channels.cache.has(t.channelId) || (await guild.channels.fetch(t.channelId).catch(() => null)))) live.push(t);
    else await setTicketStatus(ctx.db, t.id, "deleted");
  }
  if (live.length >= settings.ticketMaxOpen) {
    return replyError(interaction, `You already have an open ticket: <#${live[0]!.channelId}>`);
  }

  const me = guild.members.me!;
  if (!me.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
    return replyError(interaction, "I need the Manage Channels and Manage Roles permissions to open tickets. Ask an admin.");
  }

  const category = panel.categoryId ? guild.channels.cache.get(panel.categoryId) : undefined;
  const staffRoles = (panel.staffRoleIds ?? []).filter((id) => guild.roles.cache.has(id));
  const ticket = await reserveTicket(ctx.db, guild.id, member.id, panel.id);

  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: member.id, allow: MEMBER_ALLOW },
    { id: me.id, allow: BOT_ALLOW },
    ...staffRoles.map((id) => ({ id, allow: STAFF_ALLOW })),
  ];

  let channel: TextChannel;
  try {
    channel = await guild.channels.create({
      name: ticketName(ticket.number),
      type: ChannelType.GuildText,
      parent: category?.type === ChannelType.GuildCategory ? category.id : null,
      topic: `Ticket #${ticket.number} · ${member.user.tag} (${member.id})`,
      permissionOverwrites: overwrites,
      reason: `Ticket #${ticket.number} opened by ${member.user.tag}`,
    });
  } catch (err) {
    await discardTicket(ctx.db, ticket.id);
    log.warn(`Couldn't create a ticket channel in ${guild.name}:`, (err as Error).message);
    return replyError(interaction, "I couldn't create the ticket channel. Check that my role can manage channels in that category.");
  }
  await attachTicketChannel(ctx.db, ticket.id, channel.id);

  const text = renderTemplate(panel.openMessage?.trim() || DEFAULT_TICKET_OPEN_MESSAGE, {
    user: member.toString(),
    username: member.displayName,
    server: guild.name,
    count: guild.memberCount,
  });
  await channel.send({
    content: [member.toString(), ...staffRoles.map((id) => `<@&${id}>`)].join(" "),
    embeds: [
      new EmbedBuilder()
        .setColor(colors.accent)
        .setTitle(`Ticket #${ticket.number} · ${panel.title}`)
        .setDescription(text)
        .setFooter({ text: "Press Close when you're done." }),
    ],
    components: controls(false),
    allowedMentions: { users: [member.id], roles: staffRoles },
  });

  await interaction.editReply({ embeds: [okEmbed(`Your ticket is open: ${channel}`)] });
  await ticketLog(
    ctx,
    guild,
    new EmbedBuilder()
      .setColor(colors.accent)
      .setTitle(`Ticket #${ticket.number} opened`)
      .setDescription(`${member} opened ${channel} from **${panel.title}**.`)
      .setTimestamp(),
  );
}

// ── Closing, reopening, deleting ──

export async function closeTicket(
  ctx: BotContext,
  channel: GuildTextBasedChannel,
  ticket: TicketRow,
  by: GuildMember,
  reason: string | null,
): Promise<void> {
  await setTicketStatus(ctx.db, ticket.id, "closed", { userId: by.id, reason });
  if ("permissionOverwrites" in channel) {
    await channel.permissionOverwrites
      .edit(ticket.ownerId, { ViewChannel: false, SendMessages: false }, { reason: `Ticket closed by ${by.user.tag}` })
      .catch(() => undefined);
  }
  await channel.send({
    embeds: [
      new EmbedBuilder()
        .setColor(colors.warn)
        .setDescription(`🔒 Ticket closed by ${by}.${reason ? `\n**Reason:** ${reason}` : ""}\nStaff can reopen it or delete it (a transcript is saved).`),
    ],
    components: controls(true),
    allowedMentions: { parse: [] },
  });
  await ticketLog(
    ctx,
    channel.guild,
    new EmbedBuilder()
      .setColor(colors.warn)
      .setTitle(`Ticket #${ticket.number} closed`)
      .setDescription(`Closed by ${by}${reason ? `\n**Reason:** ${reason}` : ""}`)
      .setTimestamp(),
  );
}

export async function reopenTicket(ctx: BotContext, channel: GuildTextBasedChannel, ticket: TicketRow, by: GuildMember): Promise<void> {
  await setTicketStatus(ctx.db, ticket.id, "open");
  if ("permissionOverwrites" in channel) {
    await channel.permissionOverwrites
      .edit(ticket.ownerId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true })
      .catch(() => undefined);
  }
  await channel.send({
    content: `<@${ticket.ownerId}>`,
    embeds: [new EmbedBuilder().setColor(colors.accent).setDescription(`🔓 Ticket reopened by ${by}.`)],
    components: controls(false),
    allowedMentions: { users: [ticket.ownerId] },
  });
}

/** Saves the transcript to the ticket log (and the owner's DMs), then deletes the channel. */
export async function deleteTicket(ctx: BotContext, channel: GuildTextBasedChannel, ticket: TicketRow, by: GuildMember): Promise<void> {
  const guild = channel.guild;
  const settings = await ctx.settings.get(guild.id);
  const owner = await guild.client.users.fetch(ticket.ownerId).catch(() => null);
  const messages = await fetchHistory(channel).catch(() => []);
  const html = renderTranscript({
    serverName: guild.name,
    title: `Ticket #${ticket.number}`,
    subtitle: `Opened by ${owner?.tag ?? ticket.ownerId} on ${ticket.createdAt.toISOString().slice(0, 10)} · ${messages.length} messages`,
    messages,
  });
  const fileName = `${ticketName(ticket.number)}.html`;
  const opened = Math.floor(ticket.createdAt.getTime() / 1000);

  await ticketLog(
    ctx,
    guild,
    new EmbedBuilder()
      .setColor(colors.muted)
      .setTitle(`Ticket #${ticket.number} deleted`)
      .addFields(
        { name: "Opened by", value: `<@${ticket.ownerId}>`, inline: true },
        { name: "Claimed by", value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : "Nobody", inline: true },
        { name: "Deleted by", value: by.toString(), inline: true },
        { name: "Opened", value: `<t:${opened}:f>`, inline: true },
        { name: "Messages", value: String(messages.length), inline: true },
        ...(ticket.closeReason ? [{ name: "Close reason", value: ticket.closeReason }] : []),
      )
      .setTimestamp(),
    [new AttachmentBuilder(Buffer.from(html, "utf8"), { name: fileName })],
  );

  if (settings.ticketDmTranscript && owner) {
    await owner
      .send({
        embeds: [okEmbed(`Your ticket #${ticket.number} in **${guild.name}** was closed. Here's a copy of the conversation.`)],
        files: [new AttachmentBuilder(Buffer.from(html, "utf8"), { name: fileName })],
      })
      .catch(() => undefined); // DMs closed
  }

  await setTicketStatus(ctx.db, ticket.id, "deleted");
  setTimeout(() => {
    channel.delete(`Ticket #${ticket.number} deleted by ${by.user.tag}`).catch((err: Error) => log.warn("Couldn't delete ticket channel:", err.message));
  }, 5000);
}

export async function claim(ctx: BotContext, channel: GuildTextBasedChannel, ticket: TicketRow, by: GuildMember): Promise<string | null> {
  if (ticket.claimedBy) return ticket.claimedBy === by.id ? "You already claimed this ticket." : `<@${ticket.claimedBy}> already claimed this ticket.`;
  await claimTicket(ctx.db, ticket.id, by.id);
  await channel.send({
    embeds: [new EmbedBuilder().setColor(colors.accent).setDescription(`🙋 ${by} will handle this ticket.`)],
    allowedMentions: { parse: [] },
  });
  return null;
}

export const ticketError = (text: string) => ({ embeds: [errorEmbed(text)], flags: MessageFlags.Ephemeral }) as const;
