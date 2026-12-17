import type { Collection, GuildTextBasedChannel, Message } from "discord.js";
import { brand } from "./brand";

export interface TranscriptMessage {
  authorName: string;
  authorAvatar: string;
  bot: boolean;
  at: Date;
  content: string;
  attachments: { name: string; url: string }[];
  embeds: { title: string | null; description: string | null }[];
}

export interface TranscriptInfo {
  serverName: string;
  title: string;
  subtitle: string;
  messages: TranscriptMessage[];
}

/** Reads a channel's history, oldest first, up to `max` messages. */
export async function fetchHistory(channel: GuildTextBasedChannel, max = 2000): Promise<TranscriptMessage[]> {
  const all: Message[] = [];
  let before: string | undefined;
  while (all.length < max) {
    const page: Collection<string, Message> = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (page.size === 0) break;
    all.push(...page.values());
    before = page.last()!.id;
    if (page.size < 100) break;
  }
  return all.reverse().map((m) => ({
    authorName: m.member?.displayName ?? m.author.displayName,
    authorAvatar: m.author.displayAvatarURL({ extension: "png", size: 64 }),
    bot: m.author.bot,
    at: m.createdAt,
    content: m.cleanContent,
    attachments: [...m.attachments.values()].map((a) => ({ name: a.name, url: a.url })),
    embeds: m.embeds.map((e) => ({ title: e.title, description: e.description })),
  }));
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Escapes text and turns Discord's **bold**, *italic*, `code` and line breaks into HTML. */
function format(text: string): string {
  return escapeHtml(text)
    .replace(/```([\s\S]*?)```/g, "<pre>$1</pre>")
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\n/g, "<br>");
}

const time = (d: Date) => d.toISOString().replace("T", " ").slice(0, 16) + " UTC";

/** A self-contained HTML page of the conversation, readable in any browser. */
export function renderTranscript(info: TranscriptInfo): string {
  const rows = info.messages
    .map((m) => {
      const attachments = m.attachments
        .map((a) => `<a class="file" href="${escapeHtml(a.url)}">📎 ${escapeHtml(a.name)}</a>`)
        .join("");
      const embeds = m.embeds
        .filter((e) => e.title || e.description)
        .map(
          (e) =>
            `<div class="embed">${e.title ? `<div class="et">${format(e.title)}</div>` : ""}${e.description ? `<div>${format(e.description)}</div>` : ""}</div>`,
        )
        .join("");
      return `<div class="msg">
  <img src="${escapeHtml(m.authorAvatar)}" alt="" width="40" height="40">
  <div class="body">
    <div class="meta"><span class="name">${escapeHtml(m.authorName)}</span>${m.bot ? '<span class="tag">BOT</span>' : ""}<span class="time">${time(m.at)}</span></div>
    ${m.content ? `<div class="text" dir="auto">${format(m.content)}</div>` : ""}${embeds}${attachments}
  </div>
</div>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(info.title)} · ${escapeHtml(info.serverName)}</title>
<style>
  body { margin: 0; background: ${brand.bg}; color: ${brand.text}; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif; }
  header { padding: 24px 28px; border-bottom: 1px solid ${brand.track}; }
  h1 { margin: 0; font-size: 20px; }
  header p { margin: 4px 0 0; color: ${brand.muted}; font-size: 13px; }
  main { padding: 8px 28px 40px; max-width: 900px; }
  .msg { display: flex; gap: 14px; padding: 10px 0; }
  .msg img { border-radius: 50%; flex: none; background: ${brand.panel}; }
  .body { min-width: 0; }
  .meta { display: flex; align-items: baseline; gap: 8px; }
  .name { font-weight: 600; }
  .tag { background: ${brand.accent}; color: ${brand.bg}; font-size: 10px; font-weight: 700; padding: 1px 4px; border-radius: 3px; }
  .time { color: ${brand.muted}; font-size: 12px; }
  .text { white-space: normal; overflow-wrap: anywhere; }
  code, pre { background: ${brand.panel}; border-radius: 4px; padding: 1px 4px; font-family: ui-monospace, monospace; font-size: 13px; }
  pre { padding: 8px 10px; white-space: pre-wrap; }
  .embed { border-left: 3px solid ${brand.accent}; background: ${brand.panel}; padding: 8px 12px; border-radius: 4px; margin-top: 4px; }
  .et { font-weight: 600; }
  .file { display: inline-block; margin-top: 4px; margin-right: 8px; color: ${brand.accent}; }
  .empty { color: ${brand.muted}; padding: 24px 0; }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(info.title)}</h1>
  <p>${escapeHtml(info.serverName)} · ${escapeHtml(info.subtitle)}</p>
</header>
<main>
${rows || '<p class="empty">No messages.</p>'}
</main>
</body>
</html>
`;
}
