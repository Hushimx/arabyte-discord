import { AttachmentBuilder, EmbedBuilder, Events, type Client, type GuildMember, type PartialGuildMember } from "discord.js";
import { renderTemplate } from "@arabyte/core";
import type { BotContext } from "../context";
import { colors } from "../lib/brand";
import { fetchAvatar, renderWelcomeCard } from "../lib/cards";
import { textChannel } from "../lib/channels";
import { log } from "../lib/logger";
import { postLog } from "../lib/modlog";
import { screenJoin, skipFarewell } from "./protection";

async function card(member: GuildMember | PartialGuildMember, accent: string, kind: "welcome" | "goodbye") {
  const png = await renderWelcomeCard({
    displayName: member.displayName ?? member.user.displayName,
    serverName: member.guild.name,
    memberCount: member.guild.memberCount,
    avatar: await fetchAvatar(member.displayAvatarURL({ extension: "png", size: 256 })),
    accent,
    kind,
  });
  return new AttachmentBuilder(png, { name: `${kind}.png` });
}

export function registerMembers(client: Client, ctx: BotContext): void {
  client.on(Events.GuildMemberAdd, async (member) => {
    try {
      // Raid and new-account protection come first; a caught member gets no welcome or auto roles.
      if (await screenJoin(member, ctx)) return;
      const settings = await ctx.settings.get(member.guild.id);

      // Auto roles (bots skip them)
      const autoRoles = settings.autoRoleIds.filter((id) => member.guild.roles.cache.has(id));
      if (!member.user.bot && autoRoles.length) {
        await member.roles.add(autoRoles, "Auto role on join").catch((err: Error) => log.warn("Auto role failed:", err.message));
      }

      // Welcome message
      if (settings.welcomeEnabled) {
        const channel = await textChannel(member.guild, settings.welcomeChannelId);
        if (channel) {
          const content = renderTemplate(settings.welcomeMessage, {
            user: member.toString(),
            username: member.displayName,
            server: member.guild.name,
            count: member.guild.memberCount,
          });
          const files = settings.welcomeCard ? [await card(member, settings.accentColor, "welcome")] : [];
          await channel.send({ content, files, allowedMentions: { users: [member.id] } });
        }
      }

      // Join log
      const created = Math.floor(member.user.createdTimestamp / 1000);
      await postLog(
        ctx,
        member.guild,
        new EmbedBuilder()
          .setColor(colors.accent)
          .setAuthor({ name: "Member joined", iconURL: member.displayAvatarURL() })
          .setDescription(`${member} · ${member.user.tag}\nAccount created <t:${created}:R>`)
          .setFooter({ text: `ID ${member.id} · member #${member.guild.memberCount}` })
          .setTimestamp(),
      );
    } catch (err) {
      log.error("guildMemberAdd failed:", err);
    }
  });

  client.on(Events.GuildMemberRemove, async (member) => {
    try {
      const settings = await ctx.settings.get(member.guild.id);
      if (settings.farewellEnabled && !skipFarewell(member)) {
        const channel = await textChannel(member.guild, settings.farewellChannelId);
        if (channel) {
          const content = renderTemplate(settings.farewellMessage, {
            user: member.toString(),
            username: member.displayName ?? member.user.username,
            server: member.guild.name,
            count: member.guild.memberCount,
          });
          const files = settings.welcomeCard ? [await card(member, settings.accentColor, "goodbye")] : [];
          await channel.send({ content, files, allowedMentions: { parse: [] } });
        }
      }

      const roles = member.roles?.cache
        .filter((r) => r.id !== member.guild.id)
        .map((r) => r.toString())
        .join(" ");
      await postLog(
        ctx,
        member.guild,
        new EmbedBuilder()
          .setColor(colors.muted)
          .setAuthor({ name: "Member left", iconURL: member.displayAvatarURL() })
          .setDescription(`${member.user.tag}${roles ? `\nRoles: ${roles}` : ""}`)
          .setFooter({ text: `ID ${member.id}` })
          .setTimestamp(),
      );
    } catch (err) {
      log.error("guildMemberRemove failed:", err);
    }
  });
}
