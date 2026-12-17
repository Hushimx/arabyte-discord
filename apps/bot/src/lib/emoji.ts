/**
 * Turns what a moderator typed (a unicode emoji or <:name:id> / <a:name:id>) into:
 *  - `key`: what we store and compare with reactions (custom emoji ID, or the unicode text)
 *  - `react`: what message.react() accepts
 */
export function parseEmoji(input: string): { key: string; react: string } | null {
  const text = input.trim();
  const custom = text.match(/^<a?:(\w{2,32}):(\d{17,20})>$/);
  if (custom) return { key: custom[2]!, react: custom[2]! };
  if (/^\d{17,20}$/.test(text)) return { key: text, react: text };
  if (text.length > 0 && text.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text)) {
    return { key: text, react: text };
  }
  return null;
}

/** The stored key for a reaction's emoji. */
export function reactionKey(emoji: { id: string | null; name: string | null }): string {
  return emoji.id ?? emoji.name ?? "";
}

/** How to show a stored key in a message. */
export function displayEmoji(key: string): string {
  return /^\d{17,20}$/.test(key) ? `<:e:${key}>` : key;
}

/** Parses https://discord.com/channels/<guild>/<channel>/<message>. */
export function parseMessageLink(link: string): { guildId: string; channelId: string; messageId: string } | null {
  const m = link.trim().match(/discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})/);
  return m ? { guildId: m[1]!, channelId: m[2]!, messageId: m[3]! } : null;
}
