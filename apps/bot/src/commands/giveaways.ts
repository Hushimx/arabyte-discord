import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Guild,
} from "discord.js";
import {
  createGiveaway,
  endGiveawayNow,
  enterGiveaway,
  findGiveawayByMessage,
  getGiveaway,
  getGiveawayById,
  getMember,
  leaveGiveaway,
  listGiveaways,
  MAX_GIVEAWAY_SECONDS,
  MAX_GIVEAWAY_WINNERS,
  MIN_GIVEAWAY_SECONDS,
  parseDuration,
  type GiveawayRow,
  type GiveawayStatus,
} from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { textChannel } from "../lib/channels";
import { okEmbed, replyError, replyOk } from "../lib/embeds";
import { formatDuration } from "../lib/duration";
import { parseMessageLink } from "../lib/emoji";
import { endGiveaway, postGiveaway, refreshCountSoon, rerollGiveaway, showCancelled } from "../lib/giveaways";
import type { ButtonHandler, Command } from "./types";

/** Accepts "12", "#12", a message ID or a message link. */
async function resolveGiveaway(ctx: BotContext, guild: Guild, input: string): Promise<GiveawayRow | null> {
  const text = input.trim();
  const small = /^#?(\d{1,9})$/.exec(text);
  if (small) return getGiveaway(ctx.db, guild.id, Number(small[1]));
  const link = parseMessageLink(text);
  if (link) return link.guildId === guild.id ? findGiveawayByMessage(ctx.db, guild.id, link.messageId) : null;
  if (/^\d{17,20}$/.test(text)) return findGiveawayByMessage(ctx.db, guild.id, text);
  return null;
}

function relative(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  const text = formatDuration(s >= 3600 ? s - (s % 60) : s).split(" ").slice(0, 2).join(" ");
  return ms >= 0 ? `in ${text}` : `${text} ago`;
}

const giveawayOption = (o: import("discord.js").SlashCommandStringOption) =>
  o.setName("giveaway").setDescription("Pick from the list, or paste the message link").setRequired(true).setAutocomplete(true);

export const giveaway: Command = {
  category: "Giveaways",
  data: new SlashCommandBuilder()
    .setName("giveaway")
    .setDescription("Run giveaways.")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((s) =>
      s
        .setName("start")
        .setDescription("Start a giveaway.")
        .addStringOption((o) => o.setName("prize").setDescription("What people can win").setRequired(true).setMaxLength(200))
        .addStringOption((o) => o.setName("duration").setDescription("How long it runs, e.g. 30m, 1d, 1w (max 60d)").setRequired(true))
        .addIntegerOption((o) => o.setName("winners").setDescription("How many winners (default 1)").setMinValue(1).setMaxValue(MAX_GIVEAWAY_WINNERS))
        .addChannelOption((o) =>
          o.setName("channel").setDescription("Where to post it (default: here)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addRoleOption((o) => o.setName("required_role").setDescription("Only members with this role can enter"))
        .addIntegerOption((o) => o.setName("min_level").setDescription("Only members at this chat level or higher can enter").setMinValue(1).setMaxValue(500))
        .addIntegerOption((o) => o.setName("min_voice_level").setDescription("Only members at this voice level or higher can enter").setMinValue(1).setMaxValue(500))
        .addStringOption((o) => o.setName("description").setDescription("Extra details shown on the giveaway").setMaxLength(1000)),
    )
    .addSubcommand((s) => s.setName("end").setDescription("End a giveaway now and pick the winners.").addStringOption(giveawayOption))
    .addSubcommand((s) =>
      s
        .setName("reroll")
        .setDescription("Pick new winners for an ended giveaway.")
        .addStringOption(giveawayOption)
        .addIntegerOption((o) => o.setName("winners").setDescription("How many new winners (default 1)").setMinValue(1).setMaxValue(MAX_GIVEAWAY_WINNERS)),
    )
    .addSubcommand((s) => s.setName("cancel").setDescription("Cancel a giveaway without picking winners.").addStringOption(giveawayOption))
    .addSubcommand((s) => s.setName("list").setDescription("See the running giveaways.")),

  async autocomplete(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const statuses: GiveawayStatus[] = sub === "reroll" ? ["ended"] : ["running"];
    const typed = interaction.options.getFocused().toLowerCase();
    const rows = await listGiveaways(ctx.db, interaction.guildId, statuses, 50);
    const now = Date.now();
    await interaction.respond(
      rows
        .filter((g) => !typed || g.prize.toLowerCase().includes(typed) || String(g.id).includes(typed.replace("#", "")))
        .slice(0, 25)
        .map((g) => ({
          name: (`#${g.id} · ${g.prize}`.slice(0, 75) + ` · ${g.status === "running" ? "ends" : "ended"} ${relative(g.endsAt.getTime() - now)}`).slice(0, 100),
          value: String(g.id),
        })),
    );
  },

  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;

    if (sub === "start") {
      const seconds = parseDuration(interaction.options.getString("duration", true));
      if (!seconds || seconds < MIN_GIVEAWAY_SECONDS || seconds > MAX_GIVEAWAY_SECONDS) {
        return replyError(interaction, "Give a duration between 30s and 60d, like `30m`, `2h`, `1d12h` or `1w`.");
      }
      const target = interaction.options.getChannel("channel") ?? interaction.channel;
      const channel = target ? await textChannel(guild, target.id) : null;
      if (!channel) return replyError(interaction, "I can't post in that channel. Check that I can view it and send messages there.");
      const role = interaction.options.getRole("required_role");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const g = await createGiveaway(ctx.db, {
        guildId: guild.id,
        channelId: channel.id,
        hostId: interaction.user.id,
        prize: interaction.options.getString("prize", true),
        description: interaction.options.getString("description"),
        winnerCount: interaction.options.getInteger("winners") ?? 1,
        requiredRoleId: role && role.id !== guild.id ? role.id : null,
        minLevel: interaction.options.getInteger("min_level"),
        minVoiceLevel: interaction.options.getInteger("min_voice_level"),
        endsAt: new Date(Date.now() + seconds * 1000),
      });
      await postGiveaway(ctx, guild, g);
      return replyOk(interaction, `Giveaway #${g.id} for **${g.prize}** started in ${channel}. It ends in ${formatDuration(seconds)}.`);
    }

    if (sub === "list") {
      const rows = await listGiveaways(ctx.db, guild.id, ["running"], 25);
      if (rows.length === 0) return replyOk(interaction, "No giveaways are running. Start one with `/giveaway start`.");
      const lines = rows.map((g) => {
        const link = g.messageId ? `https://discord.com/channels/${guild.id}/${g.channelId}/${g.messageId}` : null;
        return `**#${g.id}** ${link ? `[${g.prize}](${link})` : g.prize} · ends <t:${Math.floor(g.endsAt.getTime() / 1000)}:R>`;
      });
      await interaction.reply({
        embeds: [new EmbedBuilder().setColor(colors.accent).setTitle("Running giveaways").setDescription(lines.join("\n"))],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const g = await resolveGiveaway(ctx, guild, interaction.options.getString("giveaway", true));
    if (!g) return replyError(interaction, "I couldn't find that giveaway. Pick one from the list.");

    if (sub === "end") {
      if (g.status !== "running") return replyError(interaction, "That giveaway isn't running.");
      if (!g.messageId) {
        await endGiveawayNow(ctx.db, guild.id, g.id);
        return replyOk(interaction, "It will end as soon as it's posted (within a few seconds).");
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const winners = await endGiveaway(ctx, guild, g);
      if (winners === null) return replyError(interaction, "That giveaway already ended.");
      return replyOk(interaction, winners.length ? `Ended. Winner${winners.length > 1 ? "s" : ""}: ${winners.map((id) => `<@${id}>`).join(", ")}` : "Ended with no eligible entries.");
    }

    if (sub === "reroll") {
      if (g.status !== "ended") return replyError(interaction, "You can only reroll a giveaway that has ended.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const winners = await rerollGiveaway(ctx, guild, g, interaction.options.getInteger("winners") ?? 1);
      return winners.length ? replyOk(interaction, `New winner${winners.length > 1 ? "s" : ""}: ${winners.map((id) => `<@${id}>`).join(", ")}`) : replyError(interaction, "Nobody eligible is left to win.");
    }

    if (sub === "cancel") {
      if (g.status !== "running") return replyError(interaction, "That giveaway isn't running.");
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await showCancelled(ctx, guild, g);
      return replyOk(interaction, `Cancelled giveaway #${g.id}.`);
    }
  },
};

/** The "Enter" button on a giveaway, and "Leave" on the reply to someone who already entered. */
export const giveawayButtons: ButtonHandler = {
  prefix: "gw",
  async run(interaction, [action, idText], ctx) {
    const id = Number(idText);
    if (!Number.isInteger(id)) return;
    const g = await getGiveawayById(ctx.db, id);
    if (!g || g.guildId !== interaction.guildId) return replyError(interaction, "This giveaway no longer exists.");

    if (action === "leave") {
      await leaveGiveaway(ctx.db, g.id, interaction.user.id);
      await interaction.update({ embeds: [okEmbed(`You left the giveaway for **${g.prize}**.`)], components: [] });
      refreshCountSoon(interaction.client, ctx, g.id);
      return;
    }
    if (action !== "enter") return;

    if (g.status !== "running" || g.endsAt.getTime() <= Date.now()) return replyError(interaction, "This giveaway has ended.");
    const member = interaction.member;
    if (g.requiredRoleId && !member.roles.cache.has(g.requiredRoleId)) {
      return replyError(interaction, `You need the <@&${g.requiredRoleId}> role to enter this giveaway.`);
    }
    if (g.minLevel || g.minVoiceLevel) {
      const row = await getMember(ctx.db, g.guildId, member.id);
      const chat = row?.chatLevel ?? 0;
      const voice = row?.voiceLevel ?? 0;
      if (g.minLevel && chat < g.minLevel) {
        return replyError(interaction, `You need chat level ${g.minLevel} to enter. You're chat level ${chat}; keep chatting!`);
      }
      if (g.minVoiceLevel && voice < g.minVoiceLevel) {
        return replyError(interaction, `You need voice level ${g.minVoiceLevel} to enter. You're voice level ${voice}; spend some time in voice!`);
      }
    }

    if (await enterGiveaway(ctx.db, g.id, member.id)) {
      await interaction.reply({ embeds: [okEmbed(`🎉 You're in the giveaway for **${g.prize}**. Good luck!`)], flags: MessageFlags.Ephemeral });
      refreshCountSoon(interaction.client, ctx, g.id);
      return;
    }
    await interaction.reply({
      embeds: [okEmbed(`You've already entered the giveaway for **${g.prize}**.`)],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`gw:leave:${g.id}`).setStyle(ButtonStyle.Danger).setLabel("Leave giveaway"),
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
